// Shared newline-delimited stdio JSON-RPC client powering both ACP v1
// (`AcpRpcClient`, JSON-RPC 2.0 headered frames) and Codex app-server
// (`CodexRpcClient`, headerless outbound frames).

import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

import { errorMessage, isRecord } from './cli-probe-utils.js';

export const DEFAULT_MAX_LINE_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MAX_STDERR_BYTES = 8 * 1024;
export const DEFAULT_CLOSE_GRACE_MS = 2_000;
const DEFAULT_HARD_KILL_SETTLE_MS = 1_000;
const NEWLINE_BYTE = 0x0a;
const CR_BYTE = 0x0d;

export type JsonRpcId = string | number;
export type StdioRpcRequestHandler = (
  method: string,
  params: unknown,
  id: JsonRpcId,
) => Promise<unknown> | unknown;
export type StdioRpcNotificationHandler = (method: string, params: unknown) => void;
export type StdioRpcExitInfo = {
  code: number | null;
  signal: NodeJS.Signals | null;
  error?: Error;
  stderrTail: string;
};
export type StdioRpcExitHandler = (info: StdioRpcExitInfo) => void;
export type StdioRpcErrorFactory = (
  code: number,
  message: string,
  data?: unknown,
  stderr?: string,
) => Error;

export type StdioJsonRpcClientOptions = {
  label?: string;
  includeJsonRpcHeader?: boolean;
  closeOnLineOverflow?: boolean;
  defaultTimeoutMs?: number;
  maxLineBytes?: number;
  maxStderrBytes?: number;
  closeGraceMs?: number;
  hardKillSettleMs?: number;
  detachedProcessGroup?: boolean;
  serverErrorCode?: number;
  createError?: StdioRpcErrorFactory;
  extractError?: (err: unknown) => { code: number; message: string; data?: unknown } | undefined;
  reportNotificationErrors?: boolean;
  onRequest?: StdioRpcRequestHandler;
  onNotification?: StdioRpcNotificationHandler;
  onStderr?: (chunk: string) => void;
  onMalformedLine?: (line: string, error: unknown) => void;
};

type PendingRequest = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
  cleanupSignal?: () => void;
};

const isJsonRpcId = (v: unknown): v is JsonRpcId => typeof v === 'string' || typeof v === 'number';
const cleanupPending = (entry: PendingRequest) => {
  if (entry.timer) clearTimeout(entry.timer);
  entry.cleanupSignal?.();
};
const defaultCreateError: StdioRpcErrorFactory = (code, message) =>
  Object.assign(new Error(message), { code });

export function spawnStdioChild(
  command: string,
  args: readonly string[],
  options: Omit<SpawnOptions, 'stdio'> = {},
): { child: ChildProcess; detachedProcessGroup: boolean } {
  const detached = options.detached ?? process.platform !== 'win32';
  return {
    child: spawn(command, [...args], { ...options, detached, stdio: ['pipe', 'pipe', 'pipe'] }),
    detachedProcessGroup: detached,
  };
}

function signalProcess(child: ChildProcess, signal: NodeJS.Signals, detachedGroup: boolean): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (detachedGroup && process.platform !== 'win32' && typeof child.pid === 'number') {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall back to signaling the direct child if group kill fails.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Ignore ESRCH when process has already exited.
  }
}

export class StdioJsonRpcClient {
  readonly child: ChildProcess;

  private readonly opts: StdioJsonRpcClientOptions;
  private readonly label: string;
  private readonly maxLineBytes: number;
  private readonly maxStderrBytes: number;
  private readonly serverErrorCode: number;

  private nextId = 1;
  private closed = false;
  private exited = false;
  private exitInfo: StdioRpcExitInfo | undefined;
  private closePromise: Promise<void> | undefined;

  private readonly pending = new Map<JsonRpcId, PendingRequest>();
  private requestHandler: StdioRpcRequestHandler | undefined;
  private readonly notificationHandlers = new Set<StdioRpcNotificationHandler>();
  private readonly exitHandlers = new Set<StdioRpcExitHandler>();

  private lineChunks: Buffer[] = [];
  private lineBytes = 0;
  private discardingOverflowLine = false;
  private stderrBuffer: Buffer = Buffer.alloc(0);
  private readonly stderrDecoder = new StringDecoder('utf8');

  constructor(child: ChildProcess, options: StdioJsonRpcClientOptions = {}) {
    this.child = child;
    this.opts = options;
    this.label = options.label ?? 'JSON-RPC';
    this.maxLineBytes = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
    this.maxStderrBytes = options.maxStderrBytes ?? DEFAULT_MAX_STDERR_BYTES;
    this.serverErrorCode = options.serverErrorCode ?? -32603;
    this.requestHandler = options.onRequest;
    if (options.onNotification) this.notificationHandlers.add(options.onNotification);

    if (child.exitCode !== null || child.signalCode !== null) {
      this.exited = true;
      this.closed = true;
      this.exitInfo = { code: child.exitCode, signal: child.signalCode, stderrTail: '' };
    }

    child.stdin?.on('error', () => {});
    child.stdout?.on('data', (chunk: Buffer | string) =>
      this.handleStdoutChunk(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk),
    );
    child.stdout?.on('end', () => {
      if (this.discardingOverflowLine) {
        this.discardingOverflowLine = false;
      } else if (this.lineBytes > 0) {
        this.processLineBuffer(Buffer.concat(this.lineChunks, this.lineBytes));
      }
      this.lineChunks = [];
      this.lineBytes = 0;
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      this.appendStderr(buf);
      const text = typeof chunk === 'string' ? chunk : this.stderrDecoder.write(buf);
      if (text) this.opts.onStderr?.(text);
    });
    child.stderr?.on('end', () => {
      const tail = this.stderrDecoder.end();
      if (tail) this.opts.onStderr?.(tail);
    });
    child.on('error', (error) =>
      this.handleProcessExit({ code: child.exitCode, signal: child.signalCode, error }),
    );
    child.on('exit', (code, signal) => this.handleProcessExit({ code, signal }));
  }

  get isClosed(): boolean {
    return this.closed || this.exited;
  }
  get pid(): number | undefined {
    return this.child.pid;
  }
  get stderr(): string {
    return this.stderrBuffer.toString('utf8');
  }

  onRequest(handler: StdioRpcRequestHandler): void {
    this.requestHandler = handler;
  }

  onNotification(handler: StdioRpcNotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => this.notificationHandlers.delete(handler);
  }

  onExit(handler: StdioRpcExitHandler): () => void {
    if (this.exited && this.exitInfo) {
      handler(this.exitInfo);
      return () => {};
    }
    this.exitHandlers.add(handler);
    return () => this.exitHandlers.delete(handler);
  }

  request<T = unknown>(
    method: string,
    params?: unknown,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<T> {
    if (this.closed || this.exited) {
      return Promise.reject(
        this.makeError(
          -32000,
          this.formatClosedMessage(`Cannot send RPC "${method}": transport closed`),
        ),
      );
    }
    if (options?.signal?.aborted) {
      return Promise.reject(this.makeError(-32000, `RPC "${method}" aborted`));
    }

    const id = this.nextId++;
    const message = this.frameMessage({
      id,
      method,
      ...(params !== undefined ? { params } : {}),
    });
    const timeoutMs = options?.timeoutMs ?? this.opts.defaultTimeoutMs ?? 0;

    return new Promise<T>((resolve, reject) => {
      const entry: PendingRequest = { method, resolve: resolve as (v: unknown) => void, reject };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (!this.pending.delete(id)) return;
          entry.cleanupSignal?.();
          reject(
            this.makeError(-32001, `${this.label} RPC "${method}" timed out after ${timeoutMs}ms`, {
              method,
              timeoutMs,
            }),
          );
        }, timeoutMs);
        entry.timer.unref?.();
      }
      if (options?.signal) {
        const signal = options.signal;
        const onAbort = () => {
          if (!this.pending.delete(id)) return;
          if (entry.timer) clearTimeout(entry.timer);
          reject(this.makeError(-32000, `${this.label} RPC "${method}" aborted`));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.cleanupSignal = () => signal.removeEventListener('abort', onAbort);
      }
      this.pending.set(id, entry);
      if (!this.writeMessage(message)) {
        this.pending.delete(id);
        cleanupPending(entry);
        reject(
          this.makeError(
            -32000,
            this.formatClosedMessage(`Failed to write RPC "${method}" to stdin`),
          ),
        );
      }
    });
  }

  notify(method: string, params?: unknown): boolean {
    if (this.closed || this.exited) return false;
    return this.writeMessage(
      this.frameMessage({ method, ...(params !== undefined ? { params } : {}) }),
    );
  }

  close(graceMs?: number): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.rejectAllPending(this.makeError(-32000, `${this.label} RPC client closed`));
    try {
      this.child.stdin?.end();
    } catch {
      // Ignore already-closed stdin.
    }

    if (this.exited || this.child.exitCode !== null || this.child.signalCode !== null) {
      this.exited = true;
      return (this.closePromise = Promise.resolve());
    }

    const detached = this.opts.detachedProcessGroup ?? false;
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
      const killTimer = setTimeout(
        () => {
          signalProcess(this.child, 'SIGKILL', detached);
          hardTimer = setTimeout(finish, this.opts.hardKillSettleMs ?? DEFAULT_HARD_KILL_SETTLE_MS);
          hardTimer.unref?.();
        },
        graceMs ?? this.opts.closeGraceMs ?? DEFAULT_CLOSE_GRACE_MS,
      );
      killTimer.unref?.();

      this.child.once('exit', finish);
      this.child.once('error', finish);
      signalProcess(this.child, 'SIGTERM', detached);
    });
    return this.closePromise;
  }

  private frameMessage(body: Record<string, unknown>): Record<string, unknown> {
    return this.opts.includeJsonRpcHeader !== false ? { jsonrpc: '2.0', ...body } : body;
  }

  private makeError(code: number, message: string, data?: unknown): Error {
    return (this.opts.createError ?? defaultCreateError)(
      code,
      message,
      data,
      this.stderr || undefined,
    );
  }

  private writeMessage(message: unknown): boolean {
    const stdin = this.child.stdin;
    if (!stdin || stdin.destroyed || stdin.writableEnded || !stdin.writable) return false;
    try {
      stdin.write(`${JSON.stringify(message)}\n`, 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  private appendStderr(chunk: Buffer): void {
    if (this.maxStderrBytes <= 0 || chunk.length === 0) return;
    const trimLeadingUtf8Continuation = (buf: Buffer): Buffer => {
      let start = 0;
      while (start < buf.length && (buf[start] & 0xc0) === 0x80) start += 1;
      return start > 0 ? buf.subarray(start) : buf;
    };
    if (chunk.length >= this.maxStderrBytes) {
      this.stderrBuffer = Buffer.from(
        trimLeadingUtf8Continuation(chunk.subarray(chunk.length - this.maxStderrBytes)),
      );
      return;
    }
    const combinedLen = this.stderrBuffer.length + chunk.length;
    this.stderrBuffer =
      combinedLen <= this.maxStderrBytes
        ? Buffer.concat([this.stderrBuffer, chunk], combinedLen)
        : trimLeadingUtf8Continuation(
          Buffer.concat(
            [this.stderrBuffer.subarray(combinedLen - this.maxStderrBytes), chunk],
            this.maxStderrBytes,
          ),
        );
  }

  private handleStdoutChunk(chunk: Buffer): void {
    if (this.closed && this.exited) return;
    let offset = 0;
    while (offset < chunk.length) {
      const nlIndex = chunk.indexOf(NEWLINE_BYTE, offset);
      if (this.discardingOverflowLine) {
        if (nlIndex === -1) return;
        this.discardingOverflowLine = false;
        offset = nlIndex + 1;
        continue;
      }
      if (nlIndex === -1) {
        const tail = chunk.subarray(offset);
        this.lineBytes += tail.length;
        if (this.lineBytes > this.maxLineBytes) return this.handleLineOverflow(tail, true);
        this.lineChunks.push(tail);
        return;
      }
      const segment = chunk.subarray(offset, nlIndex);
      const totalBytes = this.lineBytes + segment.length;
      if (totalBytes > this.maxLineBytes) {
        this.handleLineOverflow(segment, false);
        if (this.closed) return;
        offset = nlIndex + 1;
        continue;
      }
      const lineBuf =
        this.lineChunks.length === 0
          ? segment
          : Buffer.concat([...this.lineChunks, segment], totalBytes);
      this.lineChunks = [];
      this.lineBytes = 0;
      offset = nlIndex + 1;
      this.processLineBuffer(lineBuf);
      if (this.closed) return;
    }
  }

  private handleLineOverflow(trailingSegment: Buffer, unterminated: boolean): void {
    const err = this.makeError(
      -32700,
      `${this.label} stdout line exceeded maximum size of ${this.maxLineBytes} bytes`,
      { maxLineBytes: this.maxLineBytes },
    );
    const preview = (this.lineChunks[0] ?? trailingSegment).subarray(0, 256).toString('utf8');
    this.lineChunks = [];
    this.lineBytes = 0;
    if (this.opts.closeOnLineOverflow !== false) {
      this.rejectAllPending(err);
      void this.close();
      return;
    }
    if (unterminated) this.discardingOverflowLine = true;
    this.opts.onMalformedLine?.(preview, err);
  }

  private processLineBuffer(lineBuf: Buffer): void {
    const trimmedBuf =
      lineBuf.length > 0 && lineBuf[lineBuf.length - 1] === CR_BYTE
        ? lineBuf.subarray(0, lineBuf.length - 1)
        : lineBuf;
    const text = trimmedBuf.length > 0 ? trimmedBuf.toString('utf8').trim() : '';
    if (!text) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      return this.opts.onMalformedLine?.(text, err);
    }
    if (!isRecord(parsed)) {
      return this.opts.onMalformedLine?.(text, new Error('Expected JSON-RPC object'));
    }

    const hasMethod = typeof parsed.method === 'string';
    const hasId = isJsonRpcId(parsed.id);
    if (hasMethod && hasId) {
      this.handleIncomingRequest(parsed.method as string, parsed.params, parsed.id as JsonRpcId);
    } else if (hasMethod) {
      for (const handler of this.notificationHandlers) {
        try {
          handler(parsed.method as string, parsed.params);
        } catch (err) {
          if (this.opts.reportNotificationErrors) this.opts.onMalformedLine?.(text, err);
        }
      }
    } else if (hasId) {
      this.handleIncomingResponse(parsed.id as JsonRpcId, parsed);
    }
  }

  private handleIncomingResponse(id: JsonRpcId, parsed: Record<string, unknown>): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    cleanupPending(entry);

    if (parsed.error !== undefined && parsed.error !== null) {
      const errObj = isRecord(parsed.error) ? parsed.error : undefined;
      const code = typeof errObj?.code === 'number' ? errObj.code : this.serverErrorCode;
      const message =
        typeof errObj?.message === 'string'
          ? errObj.message
          : errObj
            ? `${this.label} RPC error for "${entry.method}"`
            : String(parsed.error);
      return entry.reject(this.makeError(code, message, errObj?.data));
    }
    entry.resolve(parsed.result);
  }

  private handleIncomingRequest(method: string, params: unknown, id: JsonRpcId): void {
    const handler = this.requestHandler;
    if (!handler) {
      return this.sendResponse({
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
    Promise.resolve()
      .then(() => handler(method, params, id))
      .then(
        (result) => this.sendResponse({ id, result: result === undefined ? null : result }),
        (err: unknown) => {
          const extracted = this.opts.extractError?.(err);
          this.sendResponse({
            id,
            error: extracted
              ? {
                code: extracted.code,
                message: extracted.message,
                ...(extracted.data !== undefined ? { data: extracted.data } : {}),
              }
              : { code: this.serverErrorCode, message: errorMessage(err) },
          });
        },
      );
  }

  private sendResponse(body: Record<string, unknown>): void {
    if (!this.closed && !this.exited) this.writeMessage(this.frameMessage(body));
  }

  private handleProcessExit(info: {
    code: number | null;
    signal: NodeJS.Signals | null;
    error?: Error;
  }): void {
    if (this.exited) return;
    this.exited = true;

    const stderrTail = this.stderr;
    const exitInfo: StdioRpcExitInfo = {
      code: info.code,
      signal: info.signal,
      ...(info.error ? { error: info.error } : {}),
      stderrTail,
    };
    this.exitInfo = exitInfo;

    const details = info.error
      ? info.error.message
      : info.signal
        ? `terminated by signal ${info.signal}`
        : `exited with code ${info.code ?? 'unknown'}`;
    const trimmedStderr = stderrTail.trim();
    this.rejectAllPending(
      this.makeError(
        -32000,
        trimmedStderr
          ? `${this.label} process ${details}\nstderr: ${trimmedStderr}`
          : `${this.label} process ${details}`,
        info,
      ),
    );

    for (const handler of this.exitHandlers) {
      try {
        handler(exitInfo);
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
      cleanupPending(entry);
      entry.reject(err);
    }
  }

  private formatClosedMessage(prefix: string): string {
    const stderr = this.stderr.trim();
    return stderr ? `${prefix} (stderr: ${stderr})` : prefix;
  }
}
