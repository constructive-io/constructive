// Loopback-only (127.0.0.1) HTTP + SSE Control API for @constructive-db/host-daemon.
//
// Security invariants (inspired by Pine's src/http.ts):
//  - Listens strictly on 127.0.0.1 with a random per-boot bearer token (timing-safe compare).
//  - Refuses direct browser-page requests carrying Origin or Sec-Fetch-Site headers.
//  - GET /events/stream?after=<seq> (or Last-Event-ID) implements lossless cursor replay:
//      1. Capture bounds = events.bounds()
//      2. Subscribe live immediately, buffering live frames into bounded `held[]`
//      3. Emit `: gap\n\n` if `after < bounds.min - 1`, `after > bounds.max`, or `after > 0 && !bounds`
//      4. Replay persisted pages `after < seq <= bounds.max` with backpressure drain
//      5. Drain `held[]` in order, then flip live — ZERO duplicates, ZERO dropped frames!
//      6. Disconnect slow readers exceeding MAX_SSE_BUFFER (4 MiB).

import crypto from 'node:crypto';
import http from 'node:http';

import { isHarnessId, type PermissionMode } from './contracts.js';
import { assertPermissionMode } from './permission-mode.js';
import type { HostApprovalDecision, HostController, HostEvent, PromptInput } from './types.js';
import { WorkspacePathError } from './workspace-ops.js';

export const MAX_SSE_BUFFER = 4 * 1024 * 1024;
const MAX_HELD_EVENTS = 4096;
const MAX_JSON_BODY = 16 * 1024 * 1024;
const SSE_PING_INTERVAL_MS = 20_000;
/** The relay gives up on a call after a minute without the start of an answer. */
const SLOW_ANSWER_MS = 15_000;

export interface HostExtraRouteContext {
  isRemote: boolean;
  clientId?: string;
}

export type HostExtraRouteHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  ctx: HostExtraRouteContext,
) => Promise<boolean> | boolean;

export interface HostHttpServerOptions {
  controller: HostController;
  /** Optional explicit bearer token; generated randomly if omitted. */
  token?: string;
  /** Port to listen on (default 0 = OS ephemeral port on 127.0.0.1). */
  port?: number;
  /** Override SSE buffer limit in tests. */
  maxSseBufferBytes?: number;
  /** Override in tests how long a slow call waits before its answer begins. */
  slowAnswerMs?: number;
  /**
   * Whether a caller from the relay may use this host. Asked for every route and
   * stream; without it, only callers on this machine are served.
   */
  authorizeRemoteClient?: (clientId: string | undefined) => boolean;
  /** Optional authenticated extension route handler (e.g. Electron Desktop RPC bridge). */
  extraRouteHandler?: HostExtraRouteHandler;
}

export interface HostHttpServer {
  readonly baseUrl: string;
  readonly port: number;
  readonly token: string;
  readonly server: http.Server;
  close(): Promise<void>;
}

export class HttpError extends Error {
  readonly status: number;
  constructor(
    status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.status = status;
  }
}

function timingSafeMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = MAX_JSON_BODY,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, 'request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new HttpError(400, 'JSON body must be an object'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new HttpError(400, 'invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function drainOrClose(res: http.ServerResponse): Promise<void> {
  if (res.destroyed || res.writableEnded) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      res.off('drain', done);
      res.off('close', done);
      res.off('error', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
    res.once('error', done);
  });
}

const POST_ROUTES = new Set([
  '/workspaces',
  '/workspaces/create',
  '/workspaces/clone',
  '/permissions/default',
  '/chats',
]);
const CHAT_POST_ACTIONS = new Set([
  'prompt',
  'steer',
  'interrupt',
  'rename',
  'model',
  'thinking',
  'permission-mode',
  'content-sync',
]);
const FS_POST_OPS = new Set(['list', 'read', 'write', 'search']);
const GIT_POST_OPS = new Set(['status', 'diff', 'stage', 'unstage', 'commit', 'log']);

function isKnownPostRoute(pathname: string, parts: string[]): boolean {
  if (POST_ROUTES.has(pathname)) return true;
  if (parts[0] === 'chats' && parts.length === 3 && CHAT_POST_ACTIONS.has(parts[2])) return true;
  if (parts[0] === 'approvals' && parts.length === 2) return true;
  if (parts[0] === 'fs' && parts.length === 2 && FS_POST_OPS.has(parts[1])) return true;
  if (parts[0] === 'git' && parts.length === 2 && GIT_POST_OPS.has(parts[1])) return true;
  return false;
}

function parseCursor(raw: string | string[] | null | undefined): number | undefined {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : undefined;
}

export async function startHostHttpServer(options: HostHttpServerOptions): Promise<HostHttpServer> {
  const { controller } = options;
  const token = options.token ?? crypto.randomBytes(24).toString('hex');
  const maxSseBuffer = options.maxSseBufferBytes ?? MAX_SSE_BUFFER;
  const openStreams = new Set<http.ServerResponse>();

  const sendJson = (res: http.ServerResponse, status: number, body: unknown): void => {
    if (res.writableEnded || res.destroyed) return;
    const raw = JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(raw),
    });
    res.end(raw);
  };

  /**
   * Answers with what `work` gives. When it takes long, the answer begins as a
   * 200 and is kept open with spaces, which JSON allows in front; a failure
   * after that can only be told as `{ error }` in the body.
   */
  const sendSlowJson = async (res: http.ServerResponse, work: Promise<unknown>): Promise<void> => {
    const keepOpen = setInterval(() => {
      if (!res.headersSent) {
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
      }
      res.write(' ');
    }, options.slowAnswerMs ?? SLOW_ANSWER_MS);
    try {
      const body = await work;
      if (res.headersSent) res.end(JSON.stringify(body));
      else sendJson(res, 200, body);
    } catch (err) {
      if (!res.headersSent) throw err;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    } finally {
      clearInterval(keepOpen);
    }
  };

  const handleSse = (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    searchParams: URLSearchParams,
  ): void => {
    const afterParam = searchParams.has('after')
      ? parseCursor(searchParams.get('after'))
      : parseCursor(req.headers['last-event-id']);
    if (searchParams.has('after') && afterParam === undefined) {
      sendJson(res, 400, { error: 'after must be a non-negative integer' });
      return;
    }

    const formatFrame = (e: HostEvent): string =>
      `${e.seq > 0 ? `id: ${e.seq}\n` : ''}data: ${JSON.stringify(e)}\n\n`;

    const bounds = afterParam !== undefined ? controller.events.bounds() : undefined;
    const cursorAheadOfHost =
      afterParam !== undefined &&
      ((bounds !== undefined && afterParam > bounds.max) ||
        (bounds === undefined && afterParam > 0));
    let replaying = afterParam !== undefined && bounds !== undefined && afterParam < bounds.max;
    const held: Buffer[] = [];
    let heldBytes = 0;

    res.setTimeout?.(0);
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    if (cursorAheadOfHost) {
      res.write(': gap\n\n');
    }
    openStreams.add(res);

    const gone = () => res.destroyed || res.writableEnded;

    const unsubscribe = controller.events.subscribe((event) => {
      if (gone()) return;
      if (!replaying) {
        if (!res.write(formatFrame(event)) && res.writableLength > maxSseBuffer) {
          res.end();
        }
        return;
      }
      const chunk = Buffer.from(formatFrame(event), 'utf8');
      heldBytes += chunk.length;
      if (held.length >= MAX_HELD_EVENTS || (held.length > 0 && heldBytes > maxSseBuffer)) {
        res.end();
        return;
      }
      held.push(chunk);
    });

    const ping = setInterval(() => {
      if (!gone() && !res.writableNeedDrain) {
        res.write(': ping\n\n');
      }
    }, SSE_PING_INTERVAL_MS);

    res.once('close', () => {
      unsubscribe();
      clearInterval(ping);
      openStreams.delete(res);
      held.length = 0;
    });

    if (!bounds || afterParam === undefined || !replaying) {
      return;
    }

    void (async () => {
      if (afterParam < bounds.min - 1) {
        res.write(': gap\n\n');
      }
      for (let cursor = afterParam; !gone(); ) {
        const page = controller.events.replayPage(cursor, 250, bounds.max);
        for (const ev of page.events) {
          if (gone()) return;
          if (!res.write(formatFrame(ev))) {
            await drainOrClose(res);
          }
        }
        if (page.done) break;
        cursor = page.cursor;
        await new Promise((r) => setImmediate(r));
      }
      while (held.length > 0 && !gone()) {
        const chunk = held.shift()!;
        heldBytes -= chunk.length;
        if (!res.write(chunk)) {
          await drainOrClose(res);
        }
      }
      replaying = false;
    })().catch(() => {
      if (!gone()) res.destroy();
    });
  };

  const server = http.createServer(async (req, res) => {
    try {
      // Loopback daemon rejects direct cross-origin web page requests.
      if (req.headers.origin || req.headers['sec-fetch-site']) {
        sendJson(res, 403, { error: 'requests from web pages are not accepted directly' });
        return;
      }

      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const method = (req.method ?? 'GET').toUpperCase();
      let parts: string[];
      try {
        parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      } catch {
        throw new HttpError(400, 'invalid percent-encoding in URL path');
      }

      if (method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      // Authenticate bearer token on every non-health route
      const authHeader = req.headers.authorization ?? '';
      const [scheme, presented] = authHeader.split(' ');
      if (scheme !== 'Bearer' || !presented || !timingSafeMatch(presented, token)) {
        sendJson(res, 401, { error: 'unauthorized' });
        return;
      }

      const isRemote = req.headers['x-constructive-remote'] === '1';
      const clientId =
        typeof req.headers['x-constructive-client-id'] === 'string'
          ? req.headers['x-constructive-client-id']
          : undefined;

      if (isRemote && !options.authorizeRemoteClient?.(clientId)) {
        sendJson(res, 403, {
          ok: false,
          code: 'owner_only',
          error: 'Only the owner of this machine may control it.',
        });
        return;
      }

      if (
        options.extraRouteHandler &&
        (await options.extraRouteHandler(req, res, url, { isRemote, clientId }))
      ) {
        return;
      }

      if (parts[0] === 'term' || url.searchParams.get('topic')?.startsWith('term.')) {
        throw new HttpError(404, 'terminals are off on this machine', 'terminals_off');
      }

      if (method === 'GET' && url.pathname === '/events/stream') {
        // Only Desktop serves this topic.
        if (url.searchParams.get('topic') === 'desktop') {
          throw new HttpError(400, "topic 'desktop' is not served by this host");
        }
        handleSse(req, res, url.searchParams);
        return;
      }

      if (method === 'GET') {
        if (url.pathname === '/overview') {
          sendJson(res, 200, await controller.getOverview());
          return;
        }
        if (url.pathname === '/facts') {
          sendJson(res, 200, await controller.getFacts());
          return;
        }
        if (url.pathname === '/workspaces') {
          sendJson(res, 200, { workspaces: await controller.listWorkspaces() });
          return;
        }
        if (url.pathname === '/chats') {
          const workspaceId = url.searchParams.get('workspaceId') ?? undefined;
          sendJson(res, 200, { chats: await controller.listChats(workspaceId) });
          return;
        }
        if (parts[0] === 'chats' && parts.length === 3 && parts[2] === 'snapshot') {
          const snap = await controller.getChatSnapshot(parts[1]);
          if (!snap) throw new HttpError(404, 'chat not found');
          sendJson(res, 200, snap);
          return;
        }
        if (url.pathname === '/approvals') {
          const chatId = url.searchParams.get('chatId') ?? undefined;
          sendJson(res, 200, { approvals: await controller.listApprovals(chatId) });
          return;
        }
        if (url.pathname === '/models') {
          sendJson(res, 200, { models: await controller.listModels() });
          return;
        }
        if (url.pathname === '/permissions/default') {
          sendJson(res, 200, { permissionMode: await controller.getDefaultPermissionMode() });
          return;
        }
        throw new HttpError(404, 'not found');
      }

      if (method === 'DELETE') {
        if (parts[0] === 'workspaces' && parts.length === 2) {
          const removed = await controller.removeWorkspace(parts[1]);
          sendJson(res, 200, { removed });
          return;
        }
        if (parts[0] === 'chats' && parts.length === 2) {
          const deleted = await controller.deleteChat(parts[1]);
          sendJson(res, 200, { deleted });
          return;
        }
        throw new HttpError(404, 'not found');
      }

      if (method !== 'POST') {
        throw new HttpError(405, 'method not allowed');
      }

      if (!isKnownPostRoute(url.pathname, parts)) {
        throw new HttpError(404, 'not found');
      }

      const body = await readJsonBody(req);

      if (url.pathname === '/workspaces') {
        if (typeof body.cwd !== 'string' || !body.cwd.trim()) {
          throw new HttpError(400, 'cwd is required');
        }
        const workspace = await controller.addWorkspace({
          cwd: body.cwd,
          name: typeof body.name === 'string' ? body.name : undefined,
        });
        sendJson(res, 200, { workspace });
        return;
      }

      if (url.pathname === '/workspaces/create' && controller.createWorkspace) {
        if (typeof body.name !== 'string') throw new HttpError(400, 'name is required');
        const workspace = await controller.createWorkspace({ name: body.name });
        sendJson(res, 200, { workspace });
        return;
      }

      if (url.pathname === '/workspaces/clone' && controller.cloneWorkspace) {
        if (typeof body.url !== 'string') throw new HttpError(400, 'url is required');
        const cloning = controller.cloneWorkspace({
          url: body.url,
          name: typeof body.name === 'string' ? body.name : undefined,
        });
        await sendSlowJson(res, cloning.then((workspace) => ({ workspace })));
        return;
      }

      if (url.pathname === '/permissions/default') {
        assertPermissionMode(body.permissionMode);
        sendJson(res, 200, await controller.setDefaultPermissionMode(body.permissionMode));
        return;
      }

      if (url.pathname === '/chats') {
        if (typeof body.workspaceId !== 'string' || !body.workspaceId) {
          throw new HttpError(400, 'workspaceId is required');
        }
        let permissionMode: PermissionMode | undefined;
        if (body.permissionMode !== undefined) {
          assertPermissionMode(body.permissionMode);
          permissionMode = body.permissionMode;
        }
        const { id, contentSync } = body;
        if (id !== undefined && typeof id !== 'string') throw new HttpError(400, 'id must be a uuid');
        if (contentSync !== undefined && typeof contentSync !== 'boolean') {
          throw new HttpError(400, 'contentSync must be true or false');
        }
        if (contentSync === false && !controller.setChatContentSync) {
          throw new HttpError(501, 'this host cannot keep what is said in a chat to itself');
        }
        const chat = await controller.createChat({
          workspaceId: body.workspaceId,
          title: typeof body.title === 'string' ? body.title : undefined,
          ...(typeof id === 'string' ? { id } : {}),
          ...(typeof contentSync === 'boolean' ? { contentSync } : {}),
          ...(permissionMode !== undefined ? { permissionMode } : {}),
        });
        sendJson(res, 200, { chat });
        return;
      }

      if (parts[0] === 'chats' && parts.length === 3) {
        const chatId = parts[1];
        const action = parts[2];
        if (action === 'prompt') {
          const clientMessageId =
            typeof body.clientMessageId === 'string' && body.clientMessageId.trim().length > 0
              ? body.clientMessageId.trim()
              : undefined;
          const input: PromptInput = {
            text: typeof body.text === 'string' ? body.text : '',
            whenBusy: body.whenBusy === 'steer' ? 'steer' : 'queue',
            images: Array.isArray(body.images) ? (body.images as PromptInput['images']) : undefined,
            clientId,
            ...(clientMessageId !== undefined ? { clientMessageId } : {}),
          };
          sendJson(res, 202, await controller.prompt(chatId, input));
          return;
        }
        if (action === 'steer') {
          if (typeof body.text !== 'string' || !body.text.trim()) {
            throw new HttpError(400, 'text is required');
          }
          sendJson(res, 200, await controller.steer(chatId, body.text));
          return;
        }
        if (action === 'interrupt') {
          sendJson(res, 200, await controller.interrupt(chatId));
          return;
        }
        if (action === 'rename') {
          if (typeof body.title !== 'string') throw new HttpError(400, 'title is required');
          const chat = await controller.renameChat(chatId, body.title);
          if (!chat) throw new HttpError(404, 'chat not found');
          sendJson(res, 200, { chat });
          return;
        }
        if (action === 'model') {
          if (typeof body.provider !== 'string' || typeof body.id !== 'string') {
            throw new HttpError(400, 'provider and id are required');
          }
          const explicitHarness =
            typeof body.harness === 'string' && isHarnessId(body.harness)
              ? body.harness
              : undefined;
          sendJson(
            res,
            200,
            await controller.setModel(chatId, body.provider, body.id, explicitHarness),
          );
          return;
        }
        if (action === 'thinking') {
          if (typeof body.level !== 'string') throw new HttpError(400, 'level is required');
          sendJson(res, 200, await controller.setThinkingLevel(chatId, body.level));
          return;
        }
        if (action === 'permission-mode') {
          assertPermissionMode(body.permissionMode);
          sendJson(res, 200, await controller.setChatPermissionMode(chatId, body.permissionMode));
          return;
        }
        if (action === 'content-sync' && controller.setChatContentSync) {
          if (typeof body.enabled !== 'boolean') {
            throw new HttpError(400, 'enabled must be true or false');
          }
          sendJson(res, 200, { chat: await controller.setChatContentSync(chatId, body.enabled) });
          return;
        }
      }

      if (parts[0] === 'approvals' && parts.length === 2) {
        const decision = body.decision as HostApprovalDecision;
        if (decision !== 'allow' && decision !== 'allow_always' && decision !== 'deny') {
          throw new HttpError(400, "decision must be 'allow', 'allow_always', or 'deny'");
        }
        const result = await controller.resolveApproval(parts[1], decision, {
          resolvedBy: clientId,
          isRemote,
        });
        const isDesktopOnly =
          result.code === 'desktop_only' ||
          (result.code === undefined && Boolean(result.reason?.toLowerCase().includes('desktop')));
        const statusCode = result.resolved ? 200 : isDesktopOnly ? 403 : 409;
        sendJson(
          res,
          statusCode,
          result.resolved
            ? { resolved: true }
            : {
              resolved: false,
              ...(result.code !== undefined ? { code: result.code } : {}),
              ...(result.priorDecision !== undefined
                ? { priorDecision: result.priorDecision }
                : {}),
              ...(result.reason !== undefined ? { reason: result.reason } : {}),
            },
        );
        return;
      }

      // Workspace FS operations
      if (parts[0] === 'fs' && parts.length === 2) {
        const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : '';
        if (!workspaceId) throw new HttpError(400, 'workspaceId is required');
        if (parts[1] === 'list') {
          const entries = await controller.fsList(
            workspaceId,
            typeof body.relPath === 'string' ? body.relPath : '',
          );
          sendJson(res, 200, { entries });
          return;
        }
        if (parts[1] === 'read') {
          if (typeof body.relPath !== 'string') throw new HttpError(400, 'relPath is required');
          const file = await controller.fsRead(
            workspaceId,
            body.relPath,
            typeof body.maxBytes === 'number' ? body.maxBytes : undefined,
          );
          sendJson(res, 200, file);
          return;
        }
        if (parts[1] === 'write') {
          if (typeof body.relPath !== 'string' || typeof body.content !== 'string') {
            throw new HttpError(400, 'relPath and content are required');
          }
          sendJson(res, 200, await controller.fsWrite(workspaceId, body.relPath, body.content));
          return;
        }
        if (parts[1] === 'search') {
          const matches = await controller.fsSearch(
            workspaceId,
            typeof body.query === 'string' ? body.query : '',
            typeof body.limit === 'number' ? body.limit : undefined,
          );
          sendJson(res, 200, { matches });
          return;
        }
      }

      // Workspace Git operations
      if (parts[0] === 'git' && parts.length === 2) {
        const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : '';
        if (!workspaceId) throw new HttpError(400, 'workspaceId is required');
        if (parts[1] === 'status') {
          sendJson(res, 200, await controller.gitStatus(workspaceId));
          return;
        }
        if (parts[1] === 'diff') {
          sendJson(
            res,
            200,
            await controller.gitDiff(
              workspaceId,
              typeof body.relPath === 'string' ? body.relPath : undefined,
              body.staged === true,
            ),
          );
          return;
        }
        if (parts[1] === 'stage') {
          const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
          sendJson(res, 200, await controller.gitStage(workspaceId, paths));
          return;
        }
        if (parts[1] === 'unstage') {
          const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
          sendJson(res, 200, await controller.gitUnstage(workspaceId, paths));
          return;
        }
        if (parts[1] === 'commit') {
          if (typeof body.message !== 'string') throw new HttpError(400, 'message is required');
          sendJson(res, 200, await controller.gitCommit(workspaceId, body.message));
          return;
        }
        if (parts[1] === 'log') {
          const commits = await controller.gitLog(
            workspaceId,
            typeof body.limit === 'number' ? body.limit : undefined,
          );
          sendJson(res, 200, { commits });
          return;
        }
      }

      throw new HttpError(404, 'not found');
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message, code: err.code });
        return;
      }
      if (err instanceof WorkspacePathError) {
        sendJson(res, 403, { error: err.message, code: 'path_refused' });
        return;
      }
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', 511, () => {
      server.off('error', reject);
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('host http server did not bind a TCP port'));
        return;
      }
      resolve(addr.port);
    });
  });

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    token,
    server,
    async close() {
      for (const stream of openStreams) {
        stream.end();
      }
      openStreams.clear();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
