// Host loopback Streamable HTTP MCP server shared across concurrent chats.
//
// Binds strictly to 127.0.0.1:0, routes per session at `/mcp/<routeId>` (non-secret)
// with a required 24-byte base64url `Authorization: Bearer <token>` header so secret
// tokens never appear in URLs or process argv, rejects browser `Origin` headers
// (anti-CSRF 403) and non-loopback `Host` headers, enforces POST-only (405) and
// 16 MiB body limit (413), sanitizes tool schemas for Go/RE2 compatibility, links
// HTTP client disconnects to tool AbortControllers, and supports an optional
// patience timeout with background status polling.

import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type {
  LoopbackMcpEndpoint,
  LoopbackMcpTool,
  LoopbackMcpToolContext,
  LoopbackMcpToolResult,
} from '../types.js';
import { sanitizeMcpSchema } from './sanitize-schema.js';

export const MAX_BODY_BYTES = 16 * 1024 * 1024;
export const DEFAULT_SERVER_NAME = 'constructive';
export const DEFAULT_SERVER_VERSION = '0.1.0';
export const TOOL_STATUS_NAME = 'constructive_tool_status';

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = [
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

export type LoopbackMcpProgressEvent = {
  chatId: string;
  callId: string;
  toolName: string;
  message: string;
  step?: number;
  total?: number;
};

export type LoopbackMcpServerOptions = {
  serverName?: string;
  serverVersion?: string;
  /** Optional patience timeout in ms before backgrounding a call. Disabled when omitted or <= 0. */
  patienceMs?: number;
  /** Expose `constructive_tool_status` to poll backgrounded calls. Defaults to true when `patienceMs > 0`. */
  enableStatusTool?: boolean;
  /** Max request body size in bytes. Defaults to 16 MiB. */
  maxBodyBytes?: number;
  /** Invoked whenever any tool calls `ctx.reportProgress`. */
  onProgress?: (event: LoopbackMcpProgressEvent) => void;
  /** Invoked whenever a tool execution throws or rejects. */
  onToolError?: (event: {
    chatId: string;
    callId: string;
    toolName: string;
    error: unknown;
  }) => void;
};

export type RegisterSessionOptions = {
  /** Override MCP server name on the returned endpoint (defaults to serverName). */
  name?: string;
  /** Advertise eager tool loading on the returned endpoint. */
  eager?: boolean;
  /** Per-session patience timeout override in ms. */
  patienceMs?: number;
  /** Per-session status polling tool override. */
  enableStatusTool?: boolean;
  /** Per-session progress callback. */
  onProgress?: (event: LoopbackMcpProgressEvent) => void;
};

export type ToolCallStatusSnapshot = {
  callId: string;
  toolName: string;
  status: 'running' | 'completed' | 'failed' | 'aborted';
  startedAt: number;
  finishedAt?: number;
  backgrounded: boolean;
  progress: Array<{ message: string; step?: number; total?: number; timestamp: number }>;
  result?: LoopbackMcpToolResult;
  error?: string;
};

type JsonRpcId = string | number | null;

type JsonRpcRequest = {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
};

type JsonRpcErrorObject = {
  code: number;
  message: string;
  data?: unknown;
};

type JsonRpcOutcome = { result: unknown } | { error: JsonRpcErrorObject };

type ActiveToolCall = {
  callId: string;
  toolName: string;
  requestId?: JsonRpcId;
  controller: AbortController;
  startedAt: number;
  finishedAt?: number;
  status: 'running' | 'completed' | 'failed' | 'aborted';
  backgrounded: boolean;
  progress: Array<{ message: string; step?: number; total?: number; timestamp: number }>;
  result?: LoopbackMcpToolResult;
  error?: string;
  patienceTimer?: ReturnType<typeof setTimeout>;
};

type SessionRecord = {
  chatId: string;
  routeId: string;
  token: string;
  endpointName: string;
  eager?: boolean;
  patienceMs: number;
  enableStatusTool: boolean;
  onProgress?: (event: LoopbackMcpProgressEvent) => void;
  tools: Map<string, LoopbackMcpTool>;
  calls: Map<string, ActiveToolCall>;
};

const MCP_PATH_RE = /^\/mcp\/([A-Za-z0-9_-]+)$/;
const MAX_RETAINED_CALLS_PER_SESSION = 64;
const MAX_PROGRESS_ENTRIES_PER_CALL = 50;

const TOOL_STATUS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    callId: {
      type: 'string',
      description: 'The callId returned in a [STILL_RUNNING] tool response.',
    },
  },
  required: ['callId'],
  additionalProperties: false,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function timingSafeTokenEqual(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    // Perform a dummy comparison of equal length to keep timing flat.
    crypto.timingSafeEqual(expectedBuf, expectedBuf);
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function negotiateProtocolVersion(requested: unknown): string {
  if (
    typeof requested === 'string' &&
    (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested;
  }
  return SUPPORTED_MCP_PROTOCOL_VERSIONS[0];
}

function parseBearerToken(headerValue: string): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(headerValue.trim());
  return match ? match[1] : null;
}

class BodyTooLargeError extends Error {
  constructor(limitBytes: number) {
    super(`Request body exceeds ${limitBytes} bytes`);
    this.name = 'BodyTooLargeError';
  }
}

function readRequestBody(req: http.IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const contentLengthHeader = req.headers['content-length'];
    if (contentLengthHeader !== undefined) {
      const parsedLength = Number(
        Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader,
      );
      if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
        reject(new BodyTooLargeError(maxBytes));
        return;
      }
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        fail(new BodyTooLargeError(maxBytes));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes).toString('utf8'));
    });

    req.on('error', (err) => {
      fail(err);
    });

    req.on('aborted', () => {
      fail(new Error('Request aborted'));
    });
  });
}

function pruneFinishedCalls(session: SessionRecord): void {
  if (session.calls.size <= MAX_RETAINED_CALLS_PER_SESSION) return;
  for (const [id, call] of session.calls) {
    if (call.status !== 'running') {
      session.calls.delete(id);
      if (session.calls.size <= MAX_RETAINED_CALLS_PER_SESSION) break;
    }
  }
}

function snapshotCall(call: ActiveToolCall): ToolCallStatusSnapshot {
  return {
    callId: call.callId,
    toolName: call.toolName,
    status: call.status,
    startedAt: call.startedAt,
    ...(call.finishedAt !== undefined ? { finishedAt: call.finishedAt } : {}),
    backgrounded: call.backgrounded,
    progress: call.progress.map((entry) => ({ ...entry })),
    ...(call.result !== undefined ? { result: call.result } : {}),
    ...(call.error !== undefined ? { error: call.error } : {}),
  };
}

export class LoopbackMcpServer {
  private readonly serverName: string;
  private readonly serverVersion: string;
  private readonly defaultPatienceMs: number;
  private readonly defaultEnableStatusTool: boolean | undefined;
  private readonly maxBodyBytes: number;
  private readonly onProgress?: (event: LoopbackMcpProgressEvent) => void;
  private readonly onToolError?: (event: {
    chatId: string;
    callId: string;
    toolName: string;
    error: unknown;
  }) => void;

  private server?: http.Server;
  private port?: number;
  private startPromise?: Promise<{ host: '127.0.0.1'; port: number }>;
  private readonly sessionsByChatId = new Map<string, SessionRecord>();
  private readonly sessionsByRouteId = new Map<string, SessionRecord>();

  constructor(options: LoopbackMcpServerOptions = {}) {
    this.serverName = options.serverName ?? DEFAULT_SERVER_NAME;
    this.serverVersion = options.serverVersion ?? DEFAULT_SERVER_VERSION;
    this.defaultPatienceMs =
      typeof options.patienceMs === 'number' && options.patienceMs > 0 ? options.patienceMs : 0;
    this.defaultEnableStatusTool = options.enableStatusTool;
    this.maxBodyBytes =
      typeof options.maxBodyBytes === 'number' && options.maxBodyBytes > 0
        ? options.maxBodyBytes
        : MAX_BODY_BYTES;
    this.onProgress = options.onProgress;
    this.onToolError = options.onToolError;
  }

  isStarted(): boolean {
    return this.server !== undefined && this.port !== undefined;
  }

  getPort(): number | undefined {
    return this.port;
  }

  getBaseUrl(): string | undefined {
    if (this.port === undefined) return undefined;
    return `http://127.0.0.1:${this.port}`;
  }

  async start(): Promise<{ host: '127.0.0.1'; port: number }> {
    if (this.port !== undefined && this.server !== undefined) {
      return { host: '127.0.0.1', port: this.port };
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    const server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });
    server.requestTimeout = 0;
    server.setTimeout(0);
    this.server = server;

    this.startPromise = new Promise<{ host: '127.0.0.1'; port: number }>((resolve, reject) => {
      const onError = (err: Error) => {
        if (this.server === server) {
          this.server = undefined;
          this.port = undefined;
          this.startPromise = undefined;
        }
        reject(err);
      };

      server.once('error', onError);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', onError);
        const addr = server.address() as AddressInfo | null;
        if (!addr || typeof addr.port !== 'number') {
          reject(new Error('Failed to bind LoopbackMcpServer on 127.0.0.1:0'));
          return;
        }
        this.port = addr.port;
        resolve({ host: '127.0.0.1', port: addr.port });
      });
    });

    return this.startPromise;
  }

  async close(): Promise<void> {
    for (const chatId of [...this.sessionsByChatId.keys()]) {
      this.unregisterSession(chatId);
    }

    const server = this.server;
    this.server = undefined;
    this.port = undefined;
    this.startPromise = undefined;

    if (!server) return;

    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err && (err as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') {
          reject(err);
          return;
        }
        resolve();
      });
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  }

  registerSession(
    chatId: string,
    tools: readonly LoopbackMcpTool[],
    options: RegisterSessionOptions = {},
  ): LoopbackMcpEndpoint {
    if (this.port === undefined) {
      throw new Error('LoopbackMcpServer must be started before registering a session');
    }

    // Revoke any previous registration for the same chatId cleanly.
    if (this.sessionsByChatId.has(chatId)) {
      this.unregisterSession(chatId);
    }

    const routeId = crypto.randomBytes(12).toString('base64url');
    const token = crypto.randomBytes(24).toString('base64url');
    const patienceMs =
      typeof options.patienceMs === 'number'
        ? Math.max(0, options.patienceMs)
        : this.defaultPatienceMs;
    const enableStatusTool =
      options.enableStatusTool ?? this.defaultEnableStatusTool ?? patienceMs > 0;
    const endpointName = options.name ?? this.serverName;

    const toolMap = new Map<string, LoopbackMcpTool>();
    for (const tool of tools) {
      toolMap.set(tool.name, tool);
    }

    const record: SessionRecord = {
      chatId,
      routeId,
      token,
      endpointName,
      ...(options.eager !== undefined ? { eager: options.eager } : {}),
      patienceMs,
      enableStatusTool,
      onProgress: options.onProgress,
      tools: toolMap,
      calls: new Map(),
    };

    this.sessionsByChatId.set(chatId, record);
    this.sessionsByRouteId.set(routeId, record);

    return {
      name: endpointName,
      url: `http://127.0.0.1:${this.port}/mcp/${routeId}`,
      token,
      ...(options.eager !== undefined ? { eager: options.eager } : {}),
    };
  }

  updateSessionTools(chatId: string, tools: readonly LoopbackMcpTool[]): boolean {
    const session = this.sessionsByChatId.get(chatId);
    if (!session) return false;
    session.tools.clear();
    for (const tool of tools) {
      session.tools.set(tool.name, tool);
    }
    return true;
  }

  unregisterSession(chatId: string): boolean {
    const session = this.sessionsByChatId.get(chatId);
    if (!session) return false;

    this.sessionsByChatId.delete(chatId);
    this.sessionsByRouteId.delete(session.routeId);

    for (const call of session.calls.values()) {
      if (call.patienceTimer) {
        clearTimeout(call.patienceTimer);
        call.patienceTimer = undefined;
      }
      if (call.status === 'running') {
        call.status = 'aborted';
        call.finishedAt = Date.now();
        call.controller.abort(new Error(`Session "${chatId}" unregistered`));
      }
    }
    session.calls.clear();
    return true;
  }

  abortSessionCalls(chatId: string, reason = 'Aborted'): number {
    const session = this.sessionsByChatId.get(chatId);
    if (!session) return 0;

    let abortedCount = 0;
    for (const call of session.calls.values()) {
      if (call.status !== 'running') continue;
      if (call.patienceTimer) {
        clearTimeout(call.patienceTimer);
        call.patienceTimer = undefined;
      }
      call.status = 'aborted';
      call.finishedAt = Date.now();
      call.controller.abort(new Error(reason));
      abortedCount += 1;
    }
    return abortedCount;
  }

  getCallStatus(chatId: string, callId: string): ToolCallStatusSnapshot | undefined {
    const session = this.sessionsByChatId.get(chatId);
    if (!session) return undefined;
    const call = session.calls.get(callId);
    return call ? snapshotCall(call) : undefined;
  }

  private isAllowedHost(hostHeader: string | undefined): boolean {
    if (!hostHeader || this.port === undefined) return false;
    const lower = hostHeader.trim().toLowerCase();
    return (
      lower === `127.0.0.1:${this.port}` ||
      lower === `localhost:${this.port}` ||
      lower === `[::1]:${this.port}`
    );
  }

  private authenticateSession(routeId: string, authHeader?: string): SessionRecord | null {
    const candidate = this.sessionsByRouteId.get(routeId);
    const bearer = authHeader ? parseBearerToken(authHeader) : null;
    if (!candidate || !bearer) {
      // Constant-time dummy check so invalid routes/headers don't short-circuit timing.
      timingSafeTokenEqual(routeId, routeId);
      return null;
    }

    if (!timingSafeTokenEqual(bearer, candidate.token)) {
      return null;
    }

    return candidate;
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    // 1. Anti-CSRF & DNS-rebinding guards: reject any browser `Origin` header and
    // any non-loopback `Host` header with 403.
    if (req.headers.origin !== undefined || !this.isAllowedHost(req.headers.host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden origin or host header' }));
      return;
    }

    // 2. Streamable HTTP POST-only endpoint (GET / PUT / DELETE / OPTIONS -> 405).
    if (req.method !== 'POST') {
      res.writeHead(405, {
        Allow: 'POST',
        'Content-Type': 'application/json',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed; use POST' }));
      return;
    }

    // 3. Route & per-session token authentication.
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?', 1)[0] ?? '/';
    const pathMatch = MCP_PATH_RE.exec(pathname);
    if (!pathMatch) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }

    const authHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;
    const session = this.authenticateSession(pathMatch[1], authHeader);
    if (!session) {
      res.writeHead(401, {
        'WWW-Authenticate': 'Bearer realm="constructive-mcp"',
        'Content-Type': 'application/json',
      });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    // 4. Read request body with strict byte cap (413 on overflow).
    let rawBody: string;
    try {
      rawBody = await readRequestBody(req, this.maxBodyBytes);
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof BodyTooLargeError) {
        res.writeHead(413, {
          'Content-Type': 'application/json',
          Connection: 'close',
        });
        res.end(JSON.stringify({ error: err.message }));
        return;
      }
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: formatErrorMessage(err) }));
      return;
    }

    // 5. Parse JSON-RPC 2.0 payload (single message or batch).
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      if (res.writableEnded) return;
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        }),
      );
      return;
    }

    const isBatch = Array.isArray(parsed);
    if (Array.isArray(parsed) && parsed.length === 0) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: empty batch' },
        }),
      );
      return;
    }

    if (!Array.isArray(parsed) && !isPlainObject(parsed)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request' },
        }),
      );
      return;
    }

    const messages: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    const responses = (
      await Promise.all(messages.map((msg) => this.dispatchJsonRpc(session, msg, req, res)))
    ).filter((reply): reply is Record<string, unknown> => reply !== undefined);

    if (res.writableEnded) return;

    if (responses.length === 0) {
      res.writeHead(202);
      res.end();
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(isBatch ? responses : responses[0]));
  }

  private async dispatchJsonRpc(
    session: SessionRecord,
    rawMessage: unknown,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<Record<string, unknown> | undefined> {
    if (!isPlainObject(rawMessage)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const msg = rawMessage as JsonRpcRequest;
    const hasId = 'id' in msg && msg.id !== undefined;
    const id: JsonRpcId = hasId ? (msg.id as JsonRpcId) : null;

    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || msg.method.length === 0) {
      if (!hasId) return undefined;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const method = msg.method;
    const params = msg.params;

    // Notifications (no id) never return a JSON-RPC response body.
    if (!hasId) {
      if (method === 'notifications/cancelled' && isPlainObject(params)) {
        this.cancelByRequestId(session, params.requestId as JsonRpcId | undefined);
      }
      return undefined;
    }

    let outcome: JsonRpcOutcome;
    try {
      outcome = await this.handleMethod(session, method, params, id, req, res);
    } catch (err) {
      outcome = {
        error: {
          code: -32603,
          message: formatErrorMessage(err),
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      ...outcome,
    };
  }

  private cancelByRequestId(session: SessionRecord, requestId: JsonRpcId | undefined): void {
    if (requestId === undefined || requestId === null) return;
    for (const call of session.calls.values()) {
      if (call.requestId === requestId && call.status === 'running') {
        if (call.patienceTimer) {
          clearTimeout(call.patienceTimer);
          call.patienceTimer = undefined;
        }
        call.status = 'aborted';
        call.finishedAt = Date.now();
        call.controller.abort(new Error('Cancelled by MCP client'));
      }
    }
  }

  private async handleMethod(
    session: SessionRecord,
    method: string,
    params: unknown,
    requestId: JsonRpcId,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<JsonRpcOutcome> {
    switch (method) {
    case 'initialize': {
      const requestedVersion = isPlainObject(params) ? params.protocolVersion : undefined;
      return {
        result: {
          protocolVersion: negotiateProtocolVersion(requestedVersion),
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: this.serverName,
            version: this.serverVersion,
          },
        },
      };
    }

    case 'ping':
      return { result: {} };

    case 'tools/list': {
      const listed: Array<{
          name: string;
          description: string;
          inputSchema: Record<string, unknown>;
        }> = [];
      for (const tool of session.tools.values()) {
        listed.push({
          name: tool.name,
          description: tool.description,
          inputSchema: sanitizeMcpSchema(tool.inputSchema),
        });
      }
      if (session.enableStatusTool && !session.tools.has(TOOL_STATUS_NAME)) {
        listed.push({
          name: TOOL_STATUS_NAME,
          description:
              'Check progress or retrieve the final result of a backgrounded Constructive tool call.',
          inputSchema: sanitizeMcpSchema(TOOL_STATUS_SCHEMA),
        });
      }
      return { result: { tools: listed } };
    }

    case 'tools/call':
      return this.handleToolCall(session, params, requestId, req, res);

    default:
      if (method.startsWith('notifications/')) {
        return { result: {} };
      }
      return {
        error: {
          code: -32601,
          message: `Method not found: ${method}`,
        },
      };
    }
  }

  private async handleToolCall(
    session: SessionRecord,
    params: unknown,
    requestId: JsonRpcId,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<JsonRpcOutcome> {
    if (!isPlainObject(params) || typeof params.name !== 'string' || params.name.length === 0) {
      return {
        error: {
          code: -32602,
          message: 'Invalid params: expected tool "name"',
        },
      };
    }

    const rawArgs = params.arguments;
    if (rawArgs !== undefined && !isPlainObject(rawArgs)) {
      return {
        error: {
          code: -32602,
          message: 'Invalid params: "arguments" must be an object',
        },
      };
    }
    const args: Record<string, unknown> = isPlainObject(rawArgs) ? rawArgs : {};
    const toolName = params.name;

    if (
      toolName === TOOL_STATUS_NAME &&
      session.enableStatusTool &&
      !session.tools.has(TOOL_STATUS_NAME)
    ) {
      return { result: this.handleStatusToolCall(session, args) };
    }

    const tool = session.tools.get(toolName);
    if (!tool) {
      return {
        result: {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: "${toolName}"` }],
        },
      };
    }

    const callId = `call_${crypto.randomBytes(12).toString('base64url')}`;
    const controller = new AbortController();
    const callRecord: ActiveToolCall = {
      callId,
      toolName,
      requestId,
      controller,
      startedAt: Date.now(),
      status: 'running',
      backgrounded: false,
      progress: [],
    };
    session.calls.set(callId, callRecord);
    pruneFinishedCalls(session);

    // Link HTTP client disconnect to the tool's AbortController.
    // Note: in Node 16+, `req` emits `'close'` as soon as the request body
    // finishes reading (`req.complete === true`). We therefore listen to
    // `res` `'close'` (checking `!res.writableFinished`) AND `req` `'close'`
    // (only when `!req.complete` or the underlying socket is already destroyed
    // before the response finished), while NEVER aborting a call that was
    // intentionally backgrounded by the patience timeout.
    const onClientDisconnect = () => {
      if (callRecord.backgrounded || callRecord.status !== 'running') return;
      if (res.writableFinished) return;
      callRecord.status = 'aborted';
      callRecord.finishedAt = Date.now();
      controller.abort(new Error('MCP HTTP client disconnected'));
    };

    const onReqClose = () => {
      if (!req.complete) {
        onClientDisconnect();
      }
    };

    res.once('close', onClientDisconnect);
    req.once('aborted', onClientDisconnect);
    req.once('close', onReqClose);

    const cleanupListeners = () => {
      res.removeListener('close', onClientDisconnect);
      req.removeListener('aborted', onClientDisconnect);
      req.removeListener('close', onReqClose);
    };

    const ctx: LoopbackMcpToolContext = {
      chatId: session.chatId,
      callId,
      signal: controller.signal,
      reportProgress: (progress) => {
        if (callRecord.progress.length >= MAX_PROGRESS_ENTRIES_PER_CALL) {
          callRecord.progress.shift();
        }
        callRecord.progress.push({
          message: progress.message,
          ...(progress.step !== undefined ? { step: progress.step } : {}),
          ...(progress.total !== undefined ? { total: progress.total } : {}),
          timestamp: Date.now(),
        });
        const event: LoopbackMcpProgressEvent = {
          chatId: session.chatId,
          callId,
          toolName,
          message: progress.message,
          ...(progress.step !== undefined ? { step: progress.step } : {}),
          ...(progress.total !== undefined ? { total: progress.total } : {}),
        };
        session.onProgress?.(event);
        this.onProgress?.(event);
      },
    };

    const executionPromise: Promise<LoopbackMcpToolResult> = Promise.resolve()
      .then(() => tool.execute(args, ctx))
      .then((toolResult) => {
        if (callRecord.status === 'running') {
          callRecord.status = toolResult.isError ? 'failed' : 'completed';
          callRecord.finishedAt = Date.now();
        }
        callRecord.result = toolResult;
        return toolResult;
      })
      .catch((err: unknown) => {
        const message = formatErrorMessage(err);
        if (callRecord.status === 'running') {
          callRecord.status = controller.signal.aborted ? 'aborted' : 'failed';
          callRecord.finishedAt = Date.now();
        }
        callRecord.error = message;
        const errorResult: LoopbackMcpToolResult = {
          isError: true,
          content: [{ type: 'text', text: message }],
        };
        callRecord.result = errorResult;
        this.onToolError?.({
          chatId: session.chatId,
          callId,
          toolName,
          error: err,
        });
        return errorResult;
      });

    if (session.patienceMs <= 0) {
      try {
        const result = await executionPromise;
        return { result: formatToolResult(result) };
      } finally {
        cleanupListeners();
      }
    }

    return await new Promise<JsonRpcOutcome>((resolve) => {
      let settled = false;

      const finish = (outcome: JsonRpcOutcome) => {
        if (settled) return;
        settled = true;
        if (callRecord.patienceTimer) {
          clearTimeout(callRecord.patienceTimer);
          callRecord.patienceTimer = undefined;
        }
        cleanupListeners();
        resolve(outcome);
      };

      callRecord.patienceTimer = setTimeout(() => {
        callRecord.backgrounded = true;
        const statusHint = session.enableStatusTool
          ? ` Poll "${TOOL_STATUS_NAME}" with {"callId":"${callId}"} to check progress or retrieve the result.`
          : ' Wait for the pending operation to finish.';
        finish({
          result: {
            isError: false,
            content: [
              {
                type: 'text',
                text: `[STILL_RUNNING] Tool "${toolName}" (callId: ${callId}) is still running.${statusHint}`,
              },
            ],
            _meta: {
              constructiveStillRunning: true,
              callId,
            },
          },
        });
      }, session.patienceMs);
      callRecord.patienceTimer.unref?.();

      void executionPromise.then((result) => {
        finish({ result: formatToolResult(result) });
      });
    });
  }

  private handleStatusToolCall(
    session: SessionRecord,
    args: Record<string, unknown>,
  ): Record<string, unknown> {
    const callId = typeof args.callId === 'string' ? args.callId : '';
    if (!callId) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Missing required argument "callId".' }],
      };
    }

    const call = session.calls.get(callId);
    if (!call) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Unknown tool callId: "${callId}".` }],
      };
    }

    const snapshot = snapshotCall(call);
    if (call.status === 'running') {
      const latestProgress = call.progress[call.progress.length - 1];
      const progressNote = latestProgress ? ` Latest progress: ${latestProgress.message}` : '';
      return {
        isError: false,
        content: [
          {
            type: 'text',
            text: `[STILL_RUNNING] Tool "${call.toolName}" (callId: ${call.callId}) is still running.${progressNote}`,
          },
        ],
        structuredContent: snapshot as unknown as Record<string, unknown>,
        _meta: {
          constructiveStillRunning: true,
          callId: call.callId,
        },
      };
    }

    if (call.result) {
      return {
        ...formatToolResult(call.result),
        structuredContent:
          call.result.structuredContent ?? (snapshot as unknown as Record<string, unknown>),
      };
    }

    return {
      isError: call.status !== 'completed',
      content: [
        {
          type: 'text',
          text: call.error ?? `Tool "${call.toolName}" finished with status "${call.status}".`,
        },
      ],
      structuredContent: snapshot as unknown as Record<string, unknown>,
    };
  }
}

function formatToolResult(result: LoopbackMcpToolResult): Record<string, unknown> {
  return {
    content: result.content,
    ...(result.structuredContent !== undefined
      ? { structuredContent: result.structuredContent }
      : {}),
    ...(result.isError !== undefined ? { isError: result.isError } : {}),
  };
}
