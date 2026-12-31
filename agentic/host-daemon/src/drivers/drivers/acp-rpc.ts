// Newline-delimited JSON-RPC 2.0 stdio transport for ACP v1 child processes.

import type { ChildProcess, SpawnOptions } from 'node:child_process';

import {
  DEFAULT_CLOSE_GRACE_MS,
  DEFAULT_MAX_LINE_BYTES,
  DEFAULT_MAX_STDERR_BYTES,
  type JsonRpcId,
  spawnStdioChild,
  StdioJsonRpcClient,
  type StdioRpcNotificationHandler,
  type StdioRpcRequestHandler,
} from './stdio-rpc.js';

export { DEFAULT_CLOSE_GRACE_MS, DEFAULT_MAX_LINE_BYTES, DEFAULT_MAX_STDERR_BYTES, type JsonRpcId };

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

export type AcpRequestHandler = StdioRpcRequestHandler;
export type AcpNotificationHandler = StdioRpcNotificationHandler;
export type AcpExitInfo = { code: number | null; signal: NodeJS.Signals | null; error?: Error };
export type AcpExitHandler = (info: AcpExitInfo) => void;

export type AcpRpcClientOptions = {
  maxLineBytes?: number;
  maxStderrBytes?: number;
  closeGraceMs?: number;
  detachedProcessGroup?: boolean;
  onRequest?: AcpRequestHandler;
  onNotification?: AcpNotificationHandler;
  onMalformedLine?: (line: string, error: unknown) => void;
};

export type AcpRpcSpawnOptions = Omit<SpawnOptions, 'stdio'> & AcpRpcClientOptions;

export class AcpRpcClient extends StdioJsonRpcClient {
  constructor(child: ChildProcess, options: AcpRpcClientOptions = {}) {
    super(child, {
      ...options,
      label: 'ACP',
      includeJsonRpcHeader: true,
      closeOnLineOverflow: true,
      serverErrorCode: -32603,
      createError: (code, message, data, stderr) => new AcpRpcError(message, code, data, stderr),
      extractError: (err) =>
        err instanceof AcpRpcError
          ? { code: err.code, message: err.message, data: err.data }
          : undefined,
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
      ...spawnOpts
    } = options;
    const spawned = spawnStdioChild(command, args, spawnOpts);
    return new AcpRpcClient(spawned.child, {
      maxLineBytes,
      maxStderrBytes,
      closeGraceMs,
      detachedProcessGroup: detachedProcessGroup ?? spawned.detachedProcessGroup,
      onRequest,
      onNotification,
      onMalformedLine,
    });
  }
}
