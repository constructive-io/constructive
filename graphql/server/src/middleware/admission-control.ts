import './types'; // for Request type

import { errors } from '@constructive-io/errors';
import type { AdmissionLease, RequestProtection } from '@constructive-io/express-context';
import {
  clientIpFrom,
  ConcurrencyLimiter,
  DEFAULT_REQUEST_PROTECTION,
  RateWindow
} from '@constructive-io/express-context';
import { Logger } from '@pgpmjs/logger';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { respondWithGraphQLError } from '../errors/graphql-response';
import { recordRefusal } from '../refusals/recorder';
import { resolveProxyHops } from './client-ip';
import { isWebSocketUpgrade } from './websocket';

const log = new Logger('admission');

/**
 * admission-control — the gate that decides whether a GraphQL request starts.
 *
 * The document gate rejects a *shape* and the timeout GUCs bound a *duration*;
 * neither refuses a request that is individually reasonable. This does, on
 * three axes:
 *
 *   1. **Concurrency**, per database. The thing being protected is this
 *      process's PostgreSQL pool, so the counter is in-process and
 *      `maxConcurrentRequests` is a per-replica budget — a cluster-wide number
 *      would need shared state on the hot path to bound something that is not
 *      shared. Over budget, a request waits up to `maxQueueWaitMs` for a slot
 *      and is then refused; it never queues unbounded, because a queue that
 *      outgrows the timeout is just latency with a memory cost.
 *
 *   2. **Open WebSockets**, per database and per client, in a budget of their
 *      own. A socket is admitted before its first message, so before it
 *      authenticates, and it holds its slot until it closes, including while
 *      it does nothing. In the request budget, sockets that never send a
 *      message would refuse every HTTP request of the database for as long as
 *      they stay open — the reason the long-lived SSE routes are kept out of
 *      it too. Sockets get the same number of slots, `maxConcurrentRequests`,
 *      counted separately, and one client address may hold at most
 *      {@link clientSocketLimit} of them, so a single client cannot take every
 *      socket either.
 *
 *   3. **Rate**, per caller per route. Keyed on the client address rather than
 *      the tenant, because a tenant-wide limit is spent *by* an anonymous
 *      flood: exhausting it takes the tenant's own API down on the attacker's
 *      behalf. This is abuse protection and fails closed, which is the opposite
 *      of a billing quota (that serves and records overage) — the two must not
 *      be conflated, and neither is a database write on the request path.
 *
 * @module middleware/admission-control
 */

/** Window the per-caller rate is counted over — `rateLimitRpm` is per minute. */
const RATE_WINDOW_MS = 60_000;

/** What a request is keyed by when it carries no resolved database. */
const UNKNOWN_DATABASE = 'unknown';

const protectionOf = (req: Request): RequestProtection =>
  req.requestProtection ?? DEFAULT_REQUEST_PROTECTION;

/**
 * The route half of the rate key.
 *
 * Per-route rather than per-request-line so a caller cannot spread a flood
 * across query strings, and so a cheap route's traffic does not spend the
 * budget an expensive one needs.
 */
const routeOf = (req: Request): string => `${req.method} ${req.baseUrl}${req.path}`;

/** Seconds for a `Retry-After` header — the smallest honest whole number. */
const retryAfterSeconds = (ms: number): string => String(Math.max(Math.ceil(ms / 1000), 1));

/** A database's sockets are not split into shares smaller than this. */
const MIN_CLIENT_SOCKETS = 8;

/**
 * How many of a database's `limit` open WebSockets one client address may
 * hold: half, so a single client cannot take them all, but never fewer than
 * {@link MIN_CLIENT_SOCKETS} — or the whole budget when it is smaller — so a
 * few people behind one address (an office, a carrier NAT) still connect when
 * the budget is small.
 */
export const clientSocketLimit = (limit: number): number => {
  const whole = Math.max(Math.floor(limit), 0);
  return Math.min(whole, Math.max(MIN_CLIENT_SOCKETS, Math.ceil(whole / 2)));
};

export interface AdmissionControlOptions {
  /**
   * How many proxies of our own sit in front of the server. Defaults to
   * `TRUSTED_PROXY_HOPS`, then to 1 when Express is configured to trust a
   * proxy at all; see `clientIpFrom` for why guessing higher is unsafe.
   */
  trustedProxyHops?: number;
}

/**
 * Rate-limit callers per route, then admit at most `maxConcurrentRequests` of
 * them per database into the handler chain. WebSocket upgrades take a slot of
 * their own budget instead (see the module comment).
 *
 * Mount after `createRequestProtectionMiddleware` (which resolves the bounds
 * this reads) and before the GraphQL handler. Order within the middleware
 * matters: the rate check is O(1) and runs first, so a flood is refused
 * without ever occupying a concurrency slot or waiting in its queue.
 */
export const createAdmissionControlMiddleware = (
  options: AdmissionControlOptions = {}
): RequestHandler => {
  const concurrency = new ConcurrencyLimiter();
  const sockets = new ConcurrencyLimiter();
  const clientSockets = new ConcurrencyLimiter();
  const rate = new RateWindow(RATE_WINDOW_MS);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const protection = protectionOf(req);
    const databaseId = req.databaseId ?? UNKNOWN_DATABASE;

    // ─── Per-caller rate ────────────────────────────────────────────────────
    const hops = resolveProxyHops(req, options.trustedProxyHops);
    const ip = clientIpFrom(req, hops);
    const rateKey = `${databaseId}\u0000${ip}\u0000${routeOf(req)}`;
    if (!rate.admit(rateKey, protection.rateLimitRpm, protection.rateLimitBurst)) {
      log.warn(`[admission] rate limit: database=${databaseId} ip=${ip} route=${routeOf(req)}`);
      recordRefusal(req, 'rate_limited', { sourceIp: ip });
      respondWithGraphQLError(res, errors.RATE_LIMITED(), {
        status: 429,
        headers: { 'Retry-After': retryAfterSeconds(rate.retryAfterMs(rateKey)) }
      });
      return;
    }

    const refuseConcurrency = (lease: AdmissionLease, limit: number, what: string): void => {
      log.warn(
        `[admission] ${what} refused: database=${databaseId} ip=${ip} ` +
          `limit=${limit} reason=${lease.refusal} waited=${lease.queuedMs}ms`
      );
      recordRefusal(req, lease.refusal === 'queue_timeout' ? 'queue_timeout' : 'concurrency_saturated', {
        sourceIp: ip
      });
      respondWithGraphQLError(
        res,
        errors.CONCURRENCY_LIMIT_REACHED({ limit, waitedMs: lease.queuedMs }),
        {
          status: 429,
          // The queue is the honest wait estimate: a slot freed sooner than
          // this and the request would already have been admitted. A client
          // over its socket share gets the same hint; it has to close one of
          // its own sockets first.
          headers: { 'Retry-After': retryAfterSeconds(protection.maxQueueWaitMs) }
        }
      );
    };

    // An upgraded socket holds its slots for its entire lifetime.
    const upgrade = isWebSocketUpgrade(req);
    const lifetime = upgrade ? req.socket : res;
    const leases: AdmissionLease[] = [];
    const releaseAll = (): void => {
      for (const held of leases) held.release();
    };

    // A client that hangs up while queued must neither keep its place in the
    // queue nor be handed the slot when its turn comes: nothing would ever
    // release it. `close` is watched from before the first wait, since a
    // listener attached only after an `acquire` resolves misses a hang-up
    // during it.
    const gone = new AbortController();
    const onClose = () => gone.abort();
    lifetime.once('close', onClose);
    // A client that hung up during an earlier async middleware closed
    // `lifetime` before this listener existed, so its 'close' never reaches it.
    if ((lifetime as { destroyed?: boolean }).destroyed) gone.abort();

    // ─── Per-client sockets ─────────────────────────────────────────────────
    // Checked before the database's sockets, and never queued: a client over
    // its share frees a slot only by closing one of its own sockets.
    if (upgrade) {
      const limit = clientSocketLimit(protection.maxConcurrentRequests);
      const lease = await clientSockets.acquire(`${databaseId}\u0000${ip}`, { limit, queueWaitMs: 0 });
      if (!lease.granted) {
        lifetime.off('close', onClose);
        refuseConcurrency(lease, limit, 'client socket');
        return;
      }
      leases.push(lease);
    }

    // ─── Per-database concurrency ───────────────────────────────────────────
    let lease: AdmissionLease;
    try {
      lease = await (upgrade ? sockets : concurrency).acquire(databaseId, {
        limit: protection.maxConcurrentRequests,
        queueWaitMs: protection.maxQueueWaitMs,
        signal: gone.signal
      });
    } catch (e) {
      lifetime.off('close', onClose);
      releaseAll();
      next(e);
      return;
    }
    lifetime.off('close', onClose);

    if (gone.signal.aborted) {
      lease.release();
      releaseAll();
      return;
    }

    if (!lease.granted) {
      releaseAll();
      refuseConcurrency(lease, protection.maxConcurrentRequests, upgrade ? 'socket' : 'concurrency');
      return;
    }
    leases.push(lease);

    // Release exactly once, whichever ends first. `close` covers the client
    // that hangs up mid-flight — without it an aborted request holds its slot
    // until the process restarts, and a client that retries on abort would
    // drain the tenant's budget one leaked slot at a time. `release` is
    // idempotent, so both listeners can fire.
    lifetime.on('close', releaseAll);
    res.on('finish', releaseAll);
    next();
  };
};
