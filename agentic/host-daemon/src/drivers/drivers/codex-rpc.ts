import { type ChildProcess, spawn } from 'node:child_process';

import { endProcessGroup } from './process-group.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_KILL_GRACE_MS = 2_000;
const DEFAULT_STDERR_LIMIT = 8_192;
const MAX_LINE_BYTES = 64 * 1024 * 1024;

export type RpcId = string | number;

export class CodexRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'CodexRpcError';
    this.code = code;
    this.data = data;
  }
}

export type CodexRpcRequestHandler = (
  method: string,
  params: unknown,
  id: RpcId,
) => Promise<unknown> | unknown;

export type CodexRpcNotificationHandler = (method: string, params: unknown) => void;

export type CodexRpcExitHandler = (info: {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderrTail: string;
}) => void;

export type CodexRpcSpawnOptions = {
  command: string;
  args: readonly string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  defaultTimeoutMs?: number;
  killGraceMs?: number;
  stderrLimit?: number;
  onStderr?: (chunk: string) => void;
  onProtocolError?: (line: string, error: unknown) => void;
};

type PendingRequest = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

export class CodexRpcClient {
  private readonly child: ChildProcess;
  private readonly defaultTimeoutMs: number;
  private readonly killGraceMs: number;
  private readonly stderrLimit: number;
  private readonly onStderrCb?: (chunk: string) => void;
  private readonly onProtocolErrorCb?: (line: string, error: unknown) => void;

  private readonly pending = new Map<RpcId, PendingRequest>();
  private nextId = 1;
  private stdoutBuf = '';
  private stderrTail = '';
  private closed = false;
  private exited = false;
  private exitNotified = false;
  private closePromise?: Promise<void>;
  private readonly detachedGroup: boolean;
  private exitCode: number | null = null;
  private exitSignal: NodeJS.Signals | null = null;
  private exitWaiters: Array<() => void> = [];

  private requestHandler?: CodexRpcRequestHandler;
  private notificationHandler?: CodexRpcNotificationHandler;
  private exitHandler?: CodexRpcExitHandler;

  constructor(
    child: ChildProcess,
    options?: {
      defaultTimeoutMs?: number;
      killGraceMs?: number;
      stderrLimit?: number;
      detachedGroup?: boolean;
      onStderr?: (chunk: string) => void;
      onProtocolError?: (line: string, error: unknown) => void;
    },
  ) {
    this.child = child;
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.killGraceMs = options?.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    this.stderrLimit = options?.stderrLimit ?? DEFAULT_STDERR_LIMIT;
    this.detachedGroup = options?.detachedGroup ?? false;
    this.onStderrCb = options?.onStderr;
    this.onProtocolErrorCb = options?.onProtocolError;

    this.attachListeners();
  }

  static spawn(options: CodexRpcSpawnOptions): CodexRpcClient {
    const detachedGroup = process.platform !== 'win32';
    const child = spawn(options.command, [...options.args], {
      cwd: options.cwd,
      env: options.env as NodeJS.ProcessEnv | undefined,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: detachedGroup,
    });
    return new CodexRpcClient(child, {
      defaultTimeoutMs: options.defaultTimeoutMs,
      killGraceMs: options.killGraceMs,
      stderrLimit: options.stderrLimit,
      detachedGroup,
      onStderr: options.onStderr,
      onProtocolError: options.onProtocolError,
    });
  }

  get isClosed(): boolean {
    return this.closed || this.exited;
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  getStderrTail(): string {
    return this.stderrTail;
  }

  onRequest(handler: CodexRpcRequestHandler): void {
    this.requestHandler = handler;
  }

  onNotification(handler: CodexRpcNotificationHandler): void {
    this.notificationHandler = handler;
  }

  onExit(handler: CodexRpcExitHandler): void {
    this.exitHandler = handler;
  }

  request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (this.closed || this.exited) {
      return Promise.reject(
        new CodexRpcError(-32000, `Cannot send "${method}": Codex app-server transport is closed.`),
      );
    }

    const id = this.nextId++;
    const payload: Record<string, unknown> =
      params === undefined ? { id, method } : { id, method, params };

    return new Promise<T>((resolve, reject) => {
      const effectiveTimeout = timeoutMs ?? this.defaultTimeoutMs;
      const entry: PendingRequest = {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
      };

      if (effectiveTimeout > 0) {
        entry.timer = setTimeout(() => {
          if (this.pending.delete(id)) {
            reject(
              new CodexRpcError(
                -32001,
                `Codex RPC request "${method}" timed out after ${effectiveTimeout}ms.`,
              ),
            );
          }
        }, effectiveTimeout);
        entry.timer.unref?.();
      }

      this.pending.set(id, entry);

      try {
        this.writeJsonLine(payload);
      } catch (err) {
        if (entry.timer) clearTimeout(entry.timer);
        this.pending.delete(id);
        reject(
          err instanceof Error
            ? err
            : new CodexRpcError(-32000, `Failed to write "${method}": ${String(err)}`),
        );
      }
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.closed || this.exited) return;
    const payload: Record<string, unknown> = params === undefined ? { method } : { method, params };
    this.writeJsonLine(payload);
  }

  private signalChild(signal: NodeJS.Signals): void {
    if (this.exited) return;
    if (this.detachedGroup && process.platform !== 'win32' && typeof this.child.pid === 'number') {
      try {
        process.kill(-this.child.pid, signal);
        return;
      } catch {
        // Fall back to direct child kill.
      }
    }
    try {
      this.child.kill(signal);
    } catch {
      // Process may already have exited.
    }
  }

  async close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.rejectAllPending(new CodexRpcError(-32000, 'Codex app-server transport closed.'));

    this.closePromise = (async () => {
      try {
        this.child.stdin?.end();
      } catch {
        // Ignore stdin close errors.
      }

      if (this.exited) return;
      this.signalChild('SIGTERM');

      let killTimer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        this.waitForExit(),
        new Promise<void>((resolve) => {
          killTimer = setTimeout(() => {
            if (!this.exited) this.signalChild('SIGKILL');
            resolve();
          }, this.killGraceMs);
          killTimer.unref?.();
        }),
      ]);

      if (killTimer) clearTimeout(killTimer);
    })();
    return this.closePromise;
  }

  // -------------------------------------------------------------------------
  // Transport internals
  // -------------------------------------------------------------------------

  private attachListeners(): void {
    this.child.stdout?.setEncoding('utf8');
    this.child.stdout?.on('data', (chunk: string) => {
      this.handleStdoutChunk(chunk);
    });

    this.child.stderr?.setEncoding('utf8');
    this.child.stderr?.on('data', (chunk: string) => {
      this.stderrTail += chunk;
      if (this.stderrTail.length > this.stderrLimit) {
        this.stderrTail = this.stderrTail.slice(this.stderrTail.length - this.stderrLimit);
      }
      this.onStderrCb?.(chunk);
    });

    this.child.stdin?.on('error', () => {
      // EPIPE during shutdown is handled by exit/close rejection.
    });

    this.child.on('error', (err) => {
      this.exited = true;
      const tail = this.stderrTail.trim();
      const message = tail ? `${err.message}\n${tail}` : err.message;
      this.rejectAllPending(new CodexRpcError(-32000, `Codex app-server spawn error: ${message}`));
      this.resolveExitWaiters();
      if (!this.exitNotified) {
        this.exitNotified = true;
        this.exitHandler?.({ code: null, signal: null, stderrTail: this.stderrTail });
      }
    });

    this.child.on('exit', (code, signal) => {
      this.exited = true;
      if (this.detachedGroup) endProcessGroup(this.child, this.killGraceMs);
      this.exitCode = code;
      this.exitSignal = signal;
      const tail = this.stderrTail.trim();
      const reason = `Codex app-server exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})${tail ? `: ${tail}` : ''}`;
      this.rejectAllPending(new CodexRpcError(-32000, reason));
      this.resolveExitWaiters();
      if (!this.exitNotified) {
        this.exitNotified = true;
        this.exitHandler?.({
          code: this.exitCode,
          signal: this.exitSignal,
          stderrTail: this.stderrTail,
        });
      }
    });
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuf += chunk;

    if (this.stdoutBuf.length > MAX_LINE_BYTES) {
      const overflowErr = new CodexRpcError(
        -32700,
        `Codex app-server exceeded max line buffer (${MAX_LINE_BYTES} bytes).`,
      );
      this.onProtocolErrorCb?.(this.stdoutBuf.slice(0, 256), overflowErr);
      this.stdoutBuf = '';
      return;
    }

    let newlineIndex = this.stdoutBuf.indexOf('\n');
    while (newlineIndex !== -1) {
      let line = this.stdoutBuf.slice(0, newlineIndex);
      this.stdoutBuf = this.stdoutBuf.slice(newlineIndex + 1);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      if (line.trim().length > 0) {
        this.handleJsonLine(line);
      }
      newlineIndex = this.stdoutBuf.indexOf('\n');
    }
  }

  private handleJsonLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      this.onProtocolErrorCb?.(line, err);
      return;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return;
    }

    // Note: Codex app-server intentionally omits `"jsonrpc": "2.0"` on the wire.
    // Accept both standard JSON-RPC 2.0 frames and Codex headerless frames.
    const msg = parsed as Record<string, unknown>;
    const hasMethod = typeof msg.method === 'string';
    const hasId = typeof msg.id === 'string' || typeof msg.id === 'number';

    if (hasMethod && hasId) {
      // Server-initiated request requiring a response.
      const id = msg.id as RpcId;
      const method = msg.method as string;
      void this.dispatchServerRequest(id, method, msg.params);
      return;
    }

    if (hasMethod) {
      // Server notification.
      const method = msg.method as string;
      try {
        this.notificationHandler?.(method, msg.params);
      } catch (err) {
        this.onProtocolErrorCb?.(line, err);
      }
      return;
    }

    if (hasId) {
      // Response to an outgoing client request.
      const id = msg.id as RpcId;
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      if (pending.timer) clearTimeout(pending.timer);

      if (msg.error !== undefined && msg.error !== null) {
        const errObj =
          typeof msg.error === 'object' ? (msg.error as Record<string, unknown>) : undefined;
        const code = typeof errObj?.code === 'number' ? errObj.code : -32000;
        const message = typeof errObj?.message === 'string' ? errObj.message : String(msg.error);
        pending.reject(new CodexRpcError(code, message, errObj?.data));
      } else {
        pending.resolve(msg.result);
      }
    }
  }

  private async dispatchServerRequest(id: RpcId, method: string, params: unknown): Promise<void> {
    if (!this.requestHandler) {
      this.sendResponseError(id, -32601, `Method not found: ${method}`);
      return;
    }
    try {
      const result = await this.requestHandler(method, params, id);
      if (!this.closed && !this.exited) {
        this.writeJsonLine({ id, result: result ?? null });
      }
    } catch (err) {
      if (err instanceof CodexRpcError) {
        this.sendResponseError(id, err.code, err.message, err.data);
      } else {
        this.sendResponseError(id, -32000, err instanceof Error ? err.message : String(err));
      }
    }
  }

  private sendResponseError(id: RpcId, code: number, message: string, data?: unknown): void {
    if (this.closed || this.exited) return;
    const errorObj: Record<string, unknown> =
      data === undefined ? { code, message } : { code, message, data };
    try {
      this.writeJsonLine({ id, error: errorObj });
    } catch {
      // Ignore write errors if peer already disconnected.
    }
  }

  private writeJsonLine(payload: Record<string, unknown>): void {
    const stdin = this.child.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) {
      throw new CodexRpcError(-32000, 'Codex app-server stdin is not writable.');
    }
    stdin.write(`${JSON.stringify(payload)}\n`);
  }

  private rejectAllPending(error: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(error);
    }
  }

  private waitForExit(): Promise<void> {
    if (this.exited) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.exitWaiters.push(resolve);
    });
  }

  private resolveExitWaiters(): void {
    const waiters = this.exitWaiters;
    this.exitWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
  }
}
