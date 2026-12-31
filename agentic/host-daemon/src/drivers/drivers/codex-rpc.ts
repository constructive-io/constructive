// Newline-delimited stdio JSON-RPC transport for `codex app-server` (headerless outbound).

import type { ChildProcess } from 'node:child_process';

import {
  type JsonRpcId,
  spawnStdioChild,
  StdioJsonRpcClient,
  type StdioRpcNotificationHandler,
  type StdioRpcRequestHandler,
} from './stdio-rpc.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

export type RpcId = JsonRpcId;
export type CodexRpcRequestHandler = StdioRpcRequestHandler;
export type CodexRpcNotificationHandler = StdioRpcNotificationHandler;
export type CodexRpcExitHandler = (info: {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderrTail: string;
}) => void;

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

export class CodexRpcClient {
  private readonly transport: StdioJsonRpcClient;
  private unsubscribeNotification?: () => void;
  private unsubscribeExit?: () => void;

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
    this.transport = new StdioJsonRpcClient(child, {
      label: 'Codex app-server',
      includeJsonRpcHeader: false,
      closeOnLineOverflow: false,
      defaultTimeoutMs: options?.defaultTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
      closeGraceMs: options?.killGraceMs,
      maxStderrBytes: options?.stderrLimit,
      detachedProcessGroup: options?.detachedGroup ?? false,
      serverErrorCode: -32000,
      reportNotificationErrors: true,
      createError: (code, message, data) => new CodexRpcError(code, message, data),
      extractError: (err) =>
        err instanceof CodexRpcError
          ? { code: err.code, message: err.message, data: err.data }
          : undefined,
      onStderr: options?.onStderr,
      onMalformedLine: options?.onProtocolError,
    });
  }

  static spawn(options: CodexRpcSpawnOptions): CodexRpcClient {
    const { child, detachedProcessGroup } = spawnStdioChild(options.command, options.args, {
      cwd: options.cwd,
      env: options.env as NodeJS.ProcessEnv | undefined,
    });
    return new CodexRpcClient(child, { ...options, detachedGroup: detachedProcessGroup });
  }

  get isClosed(): boolean {
    return this.transport.isClosed;
  }
  get pid(): number | undefined {
    return this.transport.pid;
  }
  getStderrTail(): string {
    return this.transport.stderr;
  }
  onRequest(handler: CodexRpcRequestHandler): void {
    this.transport.onRequest(handler);
  }
  onNotification(handler: CodexRpcNotificationHandler): void {
    this.unsubscribeNotification?.();
    this.unsubscribeNotification = this.transport.onNotification(handler);
  }
  onExit(handler: CodexRpcExitHandler): void {
    this.unsubscribeExit?.();
    this.unsubscribeExit = this.transport.onExit(({ code, signal, stderrTail }) =>
      handler({ code, signal, stderrTail }),
    );
  }
  request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    return this.transport.request<T>(
      method,
      params,
      timeoutMs !== undefined ? { timeoutMs } : undefined,
    );
  }
  notify(method: string, params?: unknown): void {
    this.transport.notify(method, params);
  }
  close(): Promise<void> {
    return this.transport.close();
  }
}
