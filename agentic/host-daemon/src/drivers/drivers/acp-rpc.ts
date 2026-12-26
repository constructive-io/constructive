// Newline-delimited JSON-RPC 2.0 stdio transport for ACP v1 child processes.

import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';

import { endProcessGroup } from './process-group.js';

export const DEFAULT_MAX_LINE_BYTES = 64 * 1024 * 1024; // 64 MiB
export const DEFAULT_MAX_STDERR_BYTES = 8 * 1024; // 8 KiB
export const DEFAULT_CLOSE_GRACE_MS = 2_000;

export type JsonRpcId = string | number;

type JsonRpcRequestMessage = {
  jsonrpc: '2.0';
  id: JsonRpcId;
  method: string;
  params?: unknown;
};

type JsonRpcNotificationMessage = {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
};

type JsonRpcErrorObject = {
  code: number;
  message: string;
  data?: unknown;
};

type JsonRpcResponseMessage =
  | { jsonrpc: '2.0'; id: JsonRpcId; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId; error: JsonRpcErrorObject };

export class AcpRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;
  readonly stderr?: string;

  constructor(message: string, code = -32603, data?: unknown, stderr?: string) {
    super(message);
    this.name = 'AcpRpcError';
    this.code = code;
    this.data = data;
    this.stderr = stderr;
  }
}

export type AcpRequestHandler = (
  method: string,
  params: unknown,
  id: JsonRpcId,
) => Promise<unknown> | unknown;

export type AcpNotificationHandler = (method: string, params: unknown) => void;

export type AcpExitInfo = {
  code: number | null;
  signal: NodeJS.Signals | null;
  error?: Error;
};

export type AcpExitHandler = (info: AcpExitInfo) => void;

export type AcpRpcClientOptions = {
  maxLineBytes?: number;
  maxStderrBytes?: number;
  closeGraceMs?: number;
  /** Whether the child was spawned in its own POSIX process group. */
  detachedProcessGroup?: boolean;
  onRequest?: AcpRequestHandler;
  onNotification?: AcpNotificationHandler;
  onMalformedLine?: (line: string, error: unknown) => void;
};

export type AcpRpcSpawnOptions = Omit<SpawnOptions, 'stdio'> & AcpRpcClientOptions;

type PendingRequest = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
  cleanupSignal?: () => void;
};

const NEWLINE_BYTE = 0x0a;
const CR_BYTE = 0x0d;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isJsonRpcId(value: unknown): value is JsonRpcId {
  return typeof value === 'string' || typeof value === 'number';
}

function signalProcess(
  child: ChildProcess,
  signal: NodeJS.Signals,
  detachedProcessGroup: boolean,
): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (detachedProcessGroup && process.platform !== 'win32' && typeof child.pid === 'number') {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall back to signaling the direct child if group kill fails (e.g. ESRCH/EPERM).
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Ignore ESRCH when process has already exited.
  }
}

export class AcpRpcClient {
  readonly child: ChildProcess;

  private readonly maxLineBytes: number;
  private readonly maxStderrBytes: number;
  private readonly closeGraceMs: number;
  private readonly detachedProcessGroup: boolean;
  private readonly onMalformedLine?: (line: string, error: unknown) => void;

  private nextId = 1;
  private closed = false;
  private exited = false;
  private exitInfo: AcpExitInfo | undefined;
  private closePromise: Promise<void> | undefined;

  private readonly pending = new Map<JsonRpcId, PendingRequest>();
  private requestHandler: AcpRequestHandler | undefined;
  private readonly notificationHandlers = new Set<AcpNotificationHandler>();
  private readonly exitHandlers = new Set<AcpExitHandler>();

  private lineChunks: Buffer[] = [];
  private lineBytes = 0;
  private stderrBuffer: Buffer = Buffer.alloc(0);

  constructor(child: ChildProcess, options: AcpRpcClientOptions = {}) {
    this.child = child;
    this.maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
    this.maxStderrBytes = options.maxStderrBytes ?? DEFAULT_MAX_STDERR_BYTES;
    this.closeGraceMs = options.closeGraceMs ?? DEFAULT_CLOSE_GRACE_MS;
    this.detachedProcessGroup = options.detachedProcessGroup ?? false;
    this.onMalformedLine = options.onMalformedLine;
    this.requestHandler = options.onRequest;
    if (options.onNotification) {
      this.notificationHandlers.add(options.onNotification);
    }

    if (child.exitCode !== null || child.signalCode !== null) {
      this.exited = true;
      this.closed = true;
      this.exitInfo = { code: child.exitCode, signal: child.signalCode };
    }

    // Prevent unhandled EPIPE errors when the child closes stdin early.
    child.stdin?.on('error', () => {});

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      this.handleStdoutChunk(buf);
    });

    child.stdout?.on('end', () => {
      if (this.lineBytes > 0) {
        const lineBuf = Buffer.concat(this.lineChunks, this.lineBytes);
        this.lineChunks = [];
        this.lineBytes = 0;
        this.processLineBuffer(lineBuf);
      }
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      this.appendStderr(buf);
    });

    child.on('error', (err) => {
      this.handleProcessExit({ code: child.exitCode, signal: child.signalCode, error: err });
    });

    child.on('exit', (code, signal) => {
      this.handleProcessExit({ code, signal });
    });
  }

  static spawn(
    command: string,
    args: readonly string[] = [],
    options: AcpRpcSpawnOptions = {},
  ): AcpRpcClient {
    const {
      maxLineBytes,
      maxStderrBytes,
      closeGraceMs,
      detachedProcessGroup,
      onRequest,
      onNotification,
      onMalformedLine,
      detached,
      ...spawnOpts
    } = options;
    const useDetached = detached ?? process.platform !== 'win32';
    const child = spawn(command, [...args], {
      ...spawnOpts,
      detached: useDetached,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return new AcpRpcClient(child, {
      maxLineBytes,
      maxStderrBytes,
      closeGraceMs,
      detachedProcessGroup: detachedProcessGroup ?? useDetached,
      onRequest,
      onNotification,
      onMalformedLine,
    });
  }

  get isClosed(): boolean {
    return this.closed || this.exited;
  }

  get stderr(): string {
    return this.stderrBuffer.toString('utf8');
  }

  onRequest(handler: AcpRequestHandler): void {
    this.requestHandler = handler;
  }

  onNotification(handler: AcpNotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => {
      this.notificationHandlers.delete(handler);
    };
  }

  onExit(handler: AcpExitHandler): () => void {
    if (this.exited && this.exitInfo) {
      handler(this.exitInfo);
      return () => {};
    }
    this.exitHandlers.add(handler);
    return () => {
      this.exitHandlers.delete(handler);
    };
  }

  request<T = unknown>(
    method: string,
    params?: unknown,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<T> {
    if (this.closed || this.exited) {
      return Promise.reject(
        new AcpRpcError(
          this.formatClosedMessage(`Cannot send RPC "${method}": transport closed`),
          -32000,
          undefined,
          this.stderr || undefined,
        ),
      );
    }

    if (options?.signal?.aborted) {
      return Promise.reject(new AcpRpcError(`RPC "${method}" aborted`, -32000));
    }

    const id = this.nextId++;
    const message: JsonRpcRequestMessage =
      params !== undefined
        ? { jsonrpc: '2.0', id, method, params }
        : { jsonrpc: '2.0', id, method };

    return new Promise<T>((resolve, reject) => {
      const entry: PendingRequest = {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
      };

      if (options?.timeoutMs !== undefined && options.timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (!this.pending.delete(id)) return;
          entry.cleanupSignal?.();
          reject(
            new AcpRpcError(
              `ACP RPC "${method}" timed out after ${options.timeoutMs}ms`,
              -32001,
              { method, timeoutMs: options.timeoutMs },
              this.stderr || undefined,
            ),
          );
        }, options.timeoutMs);
        entry.timer.unref?.();
      }

      if (options?.signal) {
        const signal = options.signal;
        const onAbort = () => {
          if (!this.pending.delete(id)) return;
          if (entry.timer) clearTimeout(entry.timer);
          reject(new AcpRpcError(`ACP RPC "${method}" aborted`, -32000));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.cleanupSignal = () => {
          signal.removeEventListener('abort', onAbort);
        };
      }

      this.pending.set(id, entry);

      const ok = this.writeMessage(message);
      if (!ok) {
        this.pending.delete(id);
        if (entry.timer) clearTimeout(entry.timer);
        entry.cleanupSignal?.();
        reject(
          new AcpRpcError(
            this.formatClosedMessage(`Failed to write RPC "${method}" to stdin`),
            -32000,
            undefined,
            this.stderr || undefined,
          ),
        );
      }
    });
  }

  notify(method: string, params?: unknown): boolean {
    if (this.closed || this.exited) return false;
    const message: JsonRpcNotificationMessage =
      params !== undefined ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', method };
    return this.writeMessage(message);
  }

  close(graceMs?: number): Promise<void> {
    if (this.closePromise) return this.closePromise;

    const effectiveGraceMs = graceMs ?? this.closeGraceMs;
    this.closed = true;
    this.rejectAllPending(
      new AcpRpcError('ACP RPC client closed', -32000, undefined, this.stderr || undefined),
    );

    try {
      this.child.stdin?.end();
    } catch {
      // Ignore already-closed stdin.
    }

    if (this.exited || this.child.exitCode !== null || this.child.signalCode !== null) {
      this.exited = true;
      this.closePromise = Promise.resolve();
      return this.closePromise;
    }

    this.closePromise = new Promise<void>((resolve) => {
      let settled = false;
      let hardTimer: ReturnType<typeof setTimeout> | undefined;

      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        if (hardTimer) clearTimeout(hardTimer);
        this.child.removeListener('exit', finish);
        this.child.removeListener('error', finish);
        resolve();
      };

      const killTimer = setTimeout(() => {
        signalProcess(this.child, 'SIGKILL', this.detachedProcessGroup);
        // Safety net so close() never hangs indefinitely if exit event is delayed.
        hardTimer = setTimeout(finish, 1_000);
        hardTimer.unref?.();
      }, effectiveGraceMs);
      killTimer.unref?.();

      this.child.once('exit', finish);
      this.child.once('error', finish);

      signalProcess(this.child, 'SIGTERM', this.detachedProcessGroup);
    });

    return this.closePromise;
  }

  private writeMessage(message: unknown): boolean {
    const stdin = this.child.stdin;
    if (!stdin || stdin.destroyed || stdin.writableEnded) return false;
    try {
      const payload = `${JSON.stringify(message)}\n`;
      stdin.write(payload, 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  private appendStderr(chunk: Buffer): void {
    if (this.maxStderrBytes <= 0 || chunk.length === 0) return;
    if (chunk.length >= this.maxStderrBytes) {
      this.stderrBuffer = Buffer.from(chunk.subarray(chunk.length - this.maxStderrBytes));
      return;
    }
    const combinedLen = this.stderrBuffer.length + chunk.length;
    if (combinedLen <= this.maxStderrBytes) {
      this.stderrBuffer = Buffer.concat([this.stderrBuffer, chunk], combinedLen);
      return;
    }
    const overflow = combinedLen - this.maxStderrBytes;
    const keptPrev = this.stderrBuffer.subarray(overflow);
    this.stderrBuffer = Buffer.concat([keptPrev, chunk], this.maxStderrBytes);
  }

  private handleStdoutChunk(chunk: Buffer): void {
    if (this.closed && this.exited) return;

    let offset = 0;
    while (offset < chunk.length) {
      const nlIndex = chunk.indexOf(NEWLINE_BYTE, offset);
      if (nlIndex === -1) {
        const tail = chunk.subarray(offset);
        this.lineBytes += tail.length;
        if (this.lineBytes > this.maxLineBytes) {
          this.failLineTooLong();
          return;
        }
        this.lineChunks.push(tail);
        return;
      }

      const segment = chunk.subarray(offset, nlIndex);
      const totalBytes = this.lineBytes + segment.length;
      if (totalBytes > this.maxLineBytes) {
        this.failLineTooLong();
        return;
      }

      let lineBuf: Buffer;
      if (this.lineChunks.length === 0) {
        lineBuf = segment;
      } else {
        this.lineChunks.push(segment);
        lineBuf = Buffer.concat(this.lineChunks, totalBytes);
        this.lineChunks = [];
        this.lineBytes = 0;
      }

      offset = nlIndex + 1;
      this.processLineBuffer(lineBuf);
      if (this.closed) return;
    }
  }

  private failLineTooLong(): void {
    const err = new AcpRpcError(
      `ACP stdout line exceeded maximum size of ${this.maxLineBytes} bytes`,
      -32700,
      { maxLineBytes: this.maxLineBytes },
      this.stderr || undefined,
    );
    this.lineChunks = [];
    this.lineBytes = 0;
    this.rejectAllPending(err);
    void this.close();
  }

  private processLineBuffer(lineBuf: Buffer): void {
    const trimmedBuf =
      lineBuf.length > 0 && lineBuf[lineBuf.length - 1] === CR_BYTE
        ? lineBuf.subarray(0, lineBuf.length - 1)
        : lineBuf;

    if (trimmedBuf.length === 0) return;

    const text = trimmedBuf.toString('utf8').trim();
    if (!text) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      this.onMalformedLine?.(text, err);
      return;
    }

    if (!isRecord(parsed)) {
      this.onMalformedLine?.(text, new Error('Expected JSON-RPC object'));
      return;
    }

    const hasMethod = typeof parsed.method === 'string';
    const hasId = isJsonRpcId(parsed.id);

    // Server-to-client request: has both method and id.
    if (hasMethod && hasId) {
      this.handleIncomingRequest(parsed.method as string, parsed.params, parsed.id as JsonRpcId);
      return;
    }

    // Server-to-client notification: has method and no id.
    if (hasMethod && !hasId) {
      this.handleIncomingNotification(parsed.method as string, parsed.params);
      return;
    }

    // Response to an outgoing client request: has id and no method.
    if (hasId) {
      this.handleIncomingResponse(parsed.id as JsonRpcId, parsed);
    }
  }

  private handleIncomingResponse(id: JsonRpcId, parsed: Record<string, unknown>): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    entry.cleanupSignal?.();

    if (isRecord(parsed.error)) {
      const code = typeof parsed.error.code === 'number' ? parsed.error.code : -32603;
      const message =
        typeof parsed.error.message === 'string'
          ? parsed.error.message
          : `ACP RPC error for "${entry.method}"`;
      entry.reject(new AcpRpcError(message, code, parsed.error.data, this.stderr || undefined));
      return;
    }

    entry.resolve(parsed.result);
  }

  private handleIncomingNotification(method: string, params: unknown): void {
    for (const handler of this.notificationHandlers) {
      try {
        handler(method, params);
      } catch {
        // Isolate listener failures so transport keeps reading.
      }
    }
  }

  private handleIncomingRequest(method: string, params: unknown, id: JsonRpcId): void {
    const handler = this.requestHandler;
    if (!handler) {
      this.sendResponse({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
      return;
    }

    Promise.resolve()
      .then(() => handler(method, params, id))
      .then(
        (result) => {
          this.sendResponse({
            jsonrpc: '2.0',
            id,
            result: result === undefined ? null : result,
          });
        },
        (err: unknown) => {
          if (err instanceof AcpRpcError) {
            this.sendResponse({
              jsonrpc: '2.0',
              id,
              error: {
                code: err.code,
                message: err.message,
                ...(err.data !== undefined ? { data: err.data } : {}),
              },
            });
            return;
          }
          const message = err instanceof Error ? err.message : String(err);
          this.sendResponse({
            jsonrpc: '2.0',
            id,
            error: { code: -32603, message },
          });
        },
      );
  }

  private sendResponse(response: JsonRpcResponseMessage): void {
    if (this.closed || this.exited) return;
    this.writeMessage(response);
  }

  private handleProcessExit(info: AcpExitInfo): void {
    if (this.exited) return;
    this.exited = true;
    this.exitInfo = info;
    if (this.detachedProcessGroup) endProcessGroup(this.child, this.closeGraceMs);

    const details = info.error
      ? info.error.message
      : info.signal
        ? `terminated by signal ${info.signal}`
        : `exited with code ${info.code ?? 'unknown'}`;
    const stderr = this.stderr.trim();
    const message = stderr ? `ACP process ${details}\nstderr: ${stderr}` : `ACP process ${details}`;

    this.rejectAllPending(new AcpRpcError(message, -32000, info, stderr || undefined));

    for (const handler of this.exitHandlers) {
      try {
        handler(info);
      } catch {
        // Ignore listener errors during shutdown.
      }
    }
    this.exitHandlers.clear();
  }

  private rejectAllPending(err: Error): void {
    if (this.pending.size === 0) return;
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.cleanupSignal?.();
      entry.reject(err);
    }
  }

  private formatClosedMessage(prefix: string): string {
    const stderr = this.stderr.trim();
    return stderr ? `${prefix} (stderr: ${stderr})` : prefix;
  }
}
