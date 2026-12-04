import { buildContext, createDefaultRegistry, DEFAULT_REQUEST_PROTECTION } from '@constructive-io/express-context';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import type { Express, Request, Response } from 'express';
import { SafeError } from 'grafast';
import type { GraphileCacheEntry } from 'graphile-cache';
import { cacheEvents } from 'graphile-cache';
import { IncomingMessage, ServerResponse } from 'http';
import type { Socket } from 'net';
import type { Duplex } from 'stream';

import { authenticateRequest, getBearerToken } from './auth';

const upgrades = new WeakMap<IncomingMessage, { socket: Duplex; head: Buffer }>();
const loaders = createDefaultRegistry();

/**
 * WebSocket close code 1012, Service Restart. graphql-ws clients treat it as
 * retryable: they reconnect and resubscribe their active subscriptions.
 */
export const SERVICE_RESTART_CLOSE_CODE = 1012;

/** The part of a `ws` WebSocket that retiring a handler needs. */
export interface ClosableWebSocket {
  close(code?: number, reason?: string): void;
}

interface ForwardedSocket {
  socket: Duplex;
  /** Known once graphql-ws hands the socket to a subscription. */
  webSocket?: ClosableWebSocket;
}

/** Open sockets of each cached handler, until they close. */
const socketsByEntry = new WeakMap<GraphileCacheEntry, Set<ForwardedSocket>>();
/** The same records by upgrade request, which is how a subscription finds its socket. */
const forwardedByRequest = new WeakMap<IncomingMessage, ForwardedSocket>();
/** Handlers already being retired; an upgrade that reaches one is refused. */
const retiredEntries = new WeakSet<GraphileCacheEntry>();

/**
 * Remember the WebSocket of an upgraded request when graphql-ws hands it to a
 * subscription, so that retiring the handler can close it with a code.
 */
export function rememberWebSocket(request: IncomingMessage, webSocket: ClosableWebSocket): void {
  const forwarded = forwardedByRequest.get(request);
  if (forwarded && !forwarded.webSocket) forwarded.webSocket = webSocket;
}

/**
 * Close the open sockets of a handler that is being retired, before its
 * services are released.
 *
 * Otherwise the sockets stay attached to the released instance: releasing the
 * handler's PostgreSQL subscriber ends their subscriptions with an ordinary
 * `complete`, which clients take as final, and a new subscription on such a
 * socket fails. Closing first with 1012 makes graphql-ws clients reconnect and
 * resubscribe against the handler that replaces it. A socket that never started
 * a subscription has no WebSocket on record and is ended without a close frame,
 * which clients also retry.
 *
 * @returns how many sockets were closed
 */
export function closeRetiredSockets(entry: GraphileCacheEntry): number {
  retiredEntries.add(entry);
  const sockets = socketsByEntry.get(entry);
  socketsByEntry.delete(entry);
  if (!sockets) return 0;
  for (const { socket, webSocket } of sockets) {
    try {
      if (webSocket) webSocket.close(SERVICE_RESTART_CLOSE_CODE, 'Service Restart');
      else socket.destroy();
    } catch {
      socket.destroy();
    }
  }
  return sockets.size;
}

// Every way a cached handler is retired (eviction by count, heap budget or
// TTL, a flush, a replaced entry, closing the caches) passes through the
// cache's dispose, which emits this before it starts releasing the entry.
cacheEvents.onEviction(({ entry }) => {
  closeRetiredSockets(entry);
});

export const isWebSocketUpgrade = (req: IncomingMessage): boolean => upgrades.has(req);

export function routeWebSocketUpgrade(app: Express, req: IncomingMessage, socket: Duplex, head: Buffer): void {
  if (req.url?.split('?')[0] !== '/graphql') {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    return;
  }
  upgrades.set(req, { socket, head });
  const res = new ServerResponse(req);
  res.assignSocket(socket as Socket);
  res.once('finish', () => socket.end());
  socket.once('error', () => socket.destroy());
  app(req, res);
}

export function forwardWebSocketUpgrade(req: Request, res: Response, instance: GraphileCacheEntry): boolean {
  const upgrade = upgrades.get(req);
  if (!upgrade) return false;
  upgrades.delete(req);
  const { socket, head } = upgrade;
  // Retired between the cache lookup and here: the client retries and reaches
  // the handler that replaces it. Checked first, because releasing the handler
  // also removes its upgrade listener.
  if (retiredEntries.has(instance)) {
    res.status(503).set('Retry-After', '1').end();
    return true;
  }
  if (!instance.httpServer.listenerCount('upgrade')) {
    res.status(404).end();
    return true;
  }
  res.detachSocket(socket as Socket);
  const forwarded: ForwardedSocket = { socket };
  const open = socketsByEntry.get(instance) ?? new Set<ForwardedSocket>();
  socketsByEntry.set(instance, open);
  open.add(forwarded);
  forwardedByRequest.set(req, forwarded);
  socket.once('close', () => open.delete(forwarded));
  instance.httpServer.emit('upgrade', req, socket, head);
  return true;
}

export async function authenticatedWebSocketRequest(
  request: IncomingMessage,
  params: Record<string, unknown> | undefined,
  opts: ConstructiveOptions
): Promise<Request> {
  const req = Object.create(request) as Request;
  req.headers = { ...request.headers };
  req.token = undefined;
  const requiresAuth = req.api?.isPublic !== false && !!req.api?.rlsModule;
  delete req.headers.cookie;
  const authorizations = Object.entries(params ?? {}).filter(([key]) => key.toLowerCase() === 'authorization');
  if (authorizations.length) {
    if (authorizations.length !== 1 || typeof authorizations[0][1] !== 'string') {
      throw new SafeError('Invalid authorization', { code: 'UNAUTHENTICATED' });
    }
    req.headers.authorization = authorizations[0][1];
  }
  const languages = Object.entries(params ?? {}).filter(([key]) => key.toLowerCase() === 'accept-language');
  if (languages.length) {
    if (languages.length !== 1 || typeof languages[0][1] !== 'string') {
      throw new SafeError('Invalid Accept-Language', { code: 'BAD_USER_INPUT' });
    }
    req.headers['accept-language'] = languages[0][1];
  }
  if (!getBearerToken(req) && requiresAuth) {
    throw new SafeError('Authentication required', { code: 'UNAUTHENTICATED' });
  }
  const failure = await authenticateRequest(req, opts);
  if (failure) {
    throw new SafeError(failure.error.message, failure.error.toExtensions());
  }
  if (!req.token && requiresAuth) {
    throw new SafeError('Authentication required', { code: 'UNAUTHENTICATED' });
  }
  req.constructive = buildContext(req, { pg: opts.pg, loaders });
  const standing = await req.constructive?.useModule('standing');
  if (standing && (!standing.exists || standing.suspended)) {
    throw new SafeError('Access suspended', { code: 'ACCESS_SUSPENDED' });
  }
  req.requestProtection = await req.constructive?.useModule('requestProtection') ?? DEFAULT_REQUEST_PROTECTION;
  return req;
}
