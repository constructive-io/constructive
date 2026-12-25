import { TURNSTILE_TEST_SITE_KEYS } from '@constructive-io/captcha';
import { createCsrfError, createCsrfMiddleware } from '@constructive-io/csrf';
import type { RefusalRecorder } from '@constructive-io/express-context';
import { createContextMiddleware } from '@constructive-io/express-context';
import { getEnvOptions, resolveRouterPgConfig } from '@constructive-io/graphql-env';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { serverHttpDefaults } from '@constructive-io/graphql-types';
import { middleware as parseDomains } from '@constructive-io/url-domains';
import { Logger } from '@pgpmjs/logger';
import { healthz, poweredBy, refuseUpgrade, RequestDrain, svcCache, trustProxy } from '@pgpmjs/server-utils';
import { PgpmOptions } from '@pgpmjs/types';
import cookieParser from 'cookie-parser';
import express, { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import { closeAllCaches,graphileCache } from 'graphile-cache';
import type { Server as HttpServer } from 'http';
import { Notification, Pool, PoolClient } from 'pg';
import type { Duplex } from 'stream';

import { createAgenticRouter } from './agentic';
import {
  createChallengePage,
  createChallengeScript,
  createChallengeStylesheet
} from './captcha/challenge-page';
import { closeDebugDatabasePools } from './diagnostics/debug-db-snapshot';
import type { DebugSamplerHandle } from './diagnostics/debug-sampler';
import { startDebugSampler } from './diagnostics/debug-sampler';
import {
  isDevelopmentObservabilityMode,
  isGraphqlObservabilityEnabled,
  isGraphqlObservabilityRequested,
  isLoopbackHost
} from './diagnostics/observability';
import { createAdmissionControlMiddleware } from './middleware/admission-control';
import { createApiMiddleware, createRequestLoaderRegistry } from './middleware/api';
import { createAuthenticateMiddleware, getBearerToken } from './middleware/auth';
// Auth cookie handling is done via AuthCookiePlugin in grafserv
import { clientIpMiddleware } from './middleware/client-ip';
import { parseCookieValue, rejectInvalidSessionCookieHeader, SESSION_COOKIE_NAME } from './middleware/cookie';
import { cors, isAllowedCsrfOrigin } from './middleware/cors';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { favicon } from './middleware/favicon';
import { createFlushMiddleware, flushAllServices, flushService } from './middleware/flush';
import { createFnRouter } from './middleware/fn';
import { graphile, isGraphiqlEnabled } from './middleware/graphile';
import { createDebugDatabaseMiddleware } from './middleware/observability/debug-db';
import { debugMemory } from './middleware/observability/debug-memory';
import { localObservabilityOnly } from './middleware/observability/guard';
import { createRequestLogger } from './middleware/observability/request-logger';
import { createRequestProtectionMiddleware } from './middleware/request-protection';
import { activeRoutingPool, servedDatabasePool } from './middleware/routing';
import { createStandingMiddleware } from './middleware/standing';
import { version } from './middleware/version';
import { isWebSocketUpgrade, routeWebSocketUpgrade } from './middleware/websocket';
import { withQueryDeadline } from './query-deadline';
import { createPlatformRefusalRecorder, installRefusalRecorder } from './refusals/recorder';
import { withSessionReset } from './session-reset';
import type { ShutdownTimings } from './shutdown';
import { resolveShutdownTimings, stopOnSignals } from './shutdown';

const log = new Logger('server');
const LISTENER_RETRY_MS = 5000;
const LISTENER_QUERY_TIMEOUT_MS = 5000;
const LISTENER_HEARTBEAT_MS = 30000;
const CSRF_SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Creates and starts a GraphQL server instance
 *
 * Accepts ConstructiveOptions or PgpmOptions.
 * Options are normalized using normalizeServerOptions to apply defaults.
 *
 * @param rawOpts - Server configuration options
 * @returns void (server runs until shutdown)
 *
 * @example
 * ```typescript
 * // Using ConstructiveOptions (recommended)
 * GraphQLServer({
 *   pg: { database: 'myapp' },
 *   server: { port: 4000 }
 * });
 *
 * // Using PgpmOptions
 * GraphQLServer(pgpmOptions);
 * ```
 */
export const GraphQLServer = (rawOpts: ConstructiveOptions | PgpmOptions = {}) => {
  const opts = getEnvOptions(rawOpts);
  const timings = resolveShutdownTimings(opts.server?.shutdown);
  const app = new Server(opts);
  app.addEventListener();
  app.listen();
  // Drains requests on SIGTERM/SIGINT and closes the pools after them,
  // instead of pg-cache closing them under the requests.
  stopOnSignals(app, { timings });
};

class Server {
  private app: Express;
  private opts: ConstructiveOptions;
  private listenClient: PoolClient | null = null;
  private listenRelease: ((destroy?: boolean) => void) | null = null;
  private listenerCleanup: (() => void) | null = null;
  private listenerRetry: ReturnType<typeof setTimeout> | null = null;
  private listenerConnecting = false;
  private listenerAttempt = 0;
  private shuttingDown = false;
  private closing: Promise<void> | null = null;
  private httpServer: HttpServer | null = null;
  private requestDrain: RequestDrain | null = null;
  private webSockets = new Set<Duplex>();
  private debugSampler: DebugSamplerHandle | null = null;
  private refusalRecorder: RefusalRecorder | null = null;

  constructor(opts: ConstructiveOptions) {
    // Every database pool the server and its middleware open comes from
    // these options, so each one gets the query deadline and resets the
    // session of every connection it takes back.
    this.opts = withSessionReset(withQueryDeadline(getEnvOptions(opts)));
    const effectiveOpts = this.opts;
    const routerPg = resolveRouterPgConfig(effectiveOpts);
    const observabilityRequested = isGraphqlObservabilityRequested();
    const observabilityEnabled = isGraphqlObservabilityEnabled(effectiveOpts.server?.host);

    const app = express();
    const api = createApiMiddleware(effectiveOpts);
    const authenticate = createAuthenticateMiddleware(effectiveOpts);
    const requestLogger = createRequestLogger({ observabilityEnabled });

    // Log startup configuration (non-sensitive values only)
    const apiOpts = (effectiveOpts as any).api || {};
    log.info('[server] Starting with config:', {
      database: effectiveOpts.pg?.database,
      host: effectiveOpts.pg?.host,
      port: effectiveOpts.pg?.port,
      ...(routerPg !== effectiveOpts.pg && {
        routerDatabase: routerPg.database,
        routerHost: routerPg.host,
        routerPort: routerPg.port
      }),
      serverHost: effectiveOpts.server?.host,
      serverPort: effectiveOpts.server?.port,
      apiIsPublic: apiOpts.isPublic,
      metaSchemas: apiOpts.metaSchemas?.join(',') || 'default',
      graphiqlEnabled: isGraphiqlEnabled(effectiveOpts.graphile),
      observabilityEnabled
    });

    if (observabilityRequested && !observabilityEnabled) {
      const reasons = [];
      if (!isDevelopmentObservabilityMode()) {
        reasons.push('NODE_ENV must be development');
      }
      if (!isLoopbackHost(effectiveOpts.server?.host)) {
        reasons.push('server host must be localhost, 127.0.0.1, or ::1');
      }

      log.warn(
        `GRAPHQL_OBSERVABILITY_ENABLED was requested but observability remains disabled${
          reasons.length > 0 ? `: ${reasons.join('; ')}` : ''
        }`
      );
    }

    const unsetCaptchaSettings: string[] = [];
    if (!effectiveOpts.captcha?.secretKey?.trim()) unsetCaptchaSettings.push('CAPTCHA_SECRET_KEY');
    if (!effectiveOpts.captcha?.siteKey?.trim()) unsetCaptchaSettings.push('CAPTCHA_SITE_KEY');
    if (unsetCaptchaSettings.length > 0) {
      log.warn(
        `[captcha] ${unsetCaptchaSettings.join(' and ')} ${unsetCaptchaSettings.length === 1 ? 'is' : 'are'} not set. ` +
          'A realm with enable_captcha on will have its gated calls refused until ' +
          (unsetCaptchaSettings.length === 1 ? 'it is' : 'both are') +
          '. A realm with the check off is not affected.'
      );
    }
    if (TURNSTILE_TEST_SITE_KEYS.has(effectiveOpts.captcha?.siteKey?.trim() ?? '')) {
      log.warn(
        '[captcha] CAPTCHA_SITE_KEY is a site key Cloudflare publishes for testing. ' +
          'It does not check for bots.'
      );
    }

    healthz(app);
    app.get('/version', version(effectiveOpts.server?.commit));
    if (observabilityEnabled) {
      app.get('/debug/memory', localObservabilityOnly, debugMemory);
      app.get('/debug/db', localObservabilityOnly, createDebugDatabaseMiddleware(effectiveOpts));
    } else {
      app.use('/debug', (_req, res) => {
        res.status(404).send('Not found');
      });
    }
    app.use(favicon);
    trustProxy(app, effectiveOpts.server.trustProxy);
    // Warn if a global CORS override is set in production
    const fallbackOrigin = effectiveOpts.server?.origin?.trim();
    if (fallbackOrigin && process.env.NODE_ENV === 'production') {
      if (fallbackOrigin === '*') {
        log.warn(
          'CORS wildcard ("*") is enabled in production; this effectively disables CORS and is not recommended. Prefer per-API CORS via meta schema.'
        );
      } else {
        log.warn(`CORS override origin set to ${fallbackOrigin} in production. Prefer per-API CORS via meta schema.`);
      }
    }

    app.use(poweredBy('constructive'));
    app.use(cookieParser());
    app.use(parseDomains() as RequestHandler);
    app.use(clientIpMiddleware);
    app.use(requestLogger);
    // CORS runs twice. Before routing it can only allow the platform fallback,
    // so a 404/500 from `api` still reaches that origin readably. After routing
    // it decides against the API the host resolved to (req.api).
    const corsForRoutedApi = cors(fallbackOrigin);
    app.use(corsForRoutedApi);
    app.use(api);
    app.use(corsForRoutedApi);
    // After routing, which resolves the realm the host belongs to, and before
    // authentication, because the user of this page has no account yet.
    app.get('/captcha', createChallengePage(effectiveOpts.captcha));
    app.get('/captcha.js', createChallengeScript(effectiveOpts.captcha));
    app.get('/captcha.css', createChallengeStylesheet(effectiveOpts.captcha));
    app.use((req, res, next) => isWebSocketUpgrade(req) ? next() : authenticate(req, res, next));
    app.use(createContextMiddleware({
      getRoutingPool: () => activeRoutingPool(effectiveOpts),
      loaders: createRequestLoaderRegistry(effectiveOpts)
    }));
    // A suspended (or unknown) database is refused before anything is spent on
    // the request; billing and platform admins set that state, the loader reads it.
    app.use(createStandingMiddleware());
    // Resolve the tenant's protection bounds before anything can spend budget
    // on the request (and before the GraphQL handler reads them for pgSettings).
    app.use(createRequestProtectionMiddleware());
    // Spend the width and rate bounds the line above resolved, before a
    // request can take a pool connection. Scoped to /graphql rather than
    // mounted globally because a concurrency slot is held for as long as the
    // handler runs: the SSE routes below are long-lived by design and would
    // sit in the budget for the life of the stream. The other lanes need
    // their own bound sized for streaming, not this one.
    app.use('/graphql', createAdmissionControlMiddleware());
    const graphileMiddleware = graphile(effectiveOpts);
    app.use((req, res, next) => isWebSocketUpgrade(req)
      ? graphileMiddleware(req, res, next)
      : next());

    // CSRF protection for cookie-authenticated requests
    // Skip CSRF for Bearer token auth (not vulnerable to CSRF) and anonymous requests
    const csrf = createCsrfMiddleware({
      ignoreMethods: CSRF_SAFE_METHODS,
      cookieOptions: {
        httpOnly: false, // SPA clients need to read this via document.cookie
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax'
      }
    });
    const csrfProtect: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
      // Skip CSRF only when authenticate will use the Bearer token, not the cookie
      if (getBearerToken(req)) {
        return next();
      }
      // Skip if no session cookie (anonymous requests)
      const sessionCookie = parseCookieValue(req, SESSION_COOKIE_NAME);
      if (!sessionCookie) {
        return next();
      }
      // Apply CSRF protection for cookie-authenticated requests
      csrf.protect(req as any, res as any, (err) => {
        if (err) return next(err);
        if (!CSRF_SAFE_METHODS.includes(req.method.toUpperCase()) && !isAllowedCsrfOrigin(req, fallbackOrigin)) {
          return next(createCsrfError('Request Origin is missing or not allowed', 'CSRF_ORIGIN_INVALID'));
        }
        next();
      });
    };
    const csrfSetToken: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
      csrf.setToken(req as any, res as any, next);
    };
    app.use(csrfSetToken); // Set CSRF token cookie on all requests
    // Enforce CSRF on every cookie-authenticated route: GraphQL, the agentic
    // router (/v1) and REST function invocation (/fn)
    app.use(['/graphql', '/v1', '/fn'], csrfProtect);
    // The session-cookie opt-out does not bypass CSRF: it only stops sign-in
    // responses from setting cookies (see AuthCookiePlugin).
    app.use('/graphql', rejectInvalidSessionCookieHeader);

    // LLM Agent REST API — mounted before graphile so SSE streaming
    // routes are handled without going through PostGraphile
    app.use(createAgenticRouter());

    // REST function invocation routes (POST /fn/:alias, GET /fn/invocations/:id)
    app.use(createFnRouter());

    app.use(graphileMiddleware);
    app.use(createFlushMiddleware(effectiveOpts));

    // Error handling - MUST be LAST
    app.use(notFoundHandler); // Catches unmatched routes (404)
    app.use(errorHandler); // Catches all thrown errors

    this.app = app;
    this.debugSampler = observabilityEnabled ? startDebugSampler(effectiveOpts) : null;

    // Refusals are counted in memory by the middleware above and flushed to
    // the platform table on a timer; the request path never touches the pool.
    this.refusalRecorder = createPlatformRefusalRecorder(effectiveOpts);
    installRefusalRecorder(this.refusalRecorder);
    this.refusalRecorder.start();
  }

  listen(): HttpServer {
    const { server } = this.opts;
    const httpServer = this.app.listen(server?.port, server?.host, () =>
      log.info(`listening at http://${server?.host}:${server?.port}`)
    );
    // Node would close idle connections after 5 s, before the proxy in front
    // does, and fail the request the proxy may be sending on one with a 502.
    httpServer.keepAliveTimeout = server?.http?.keepAliveTimeoutMs ?? serverHttpDefaults.keepAliveTimeoutMs;

    const requestDrain = new RequestDrain(httpServer, this.webSockets);
    httpServer.on('upgrade', (req, socket, head) => {
      if (requestDrain.isDraining) {
        refuseUpgrade(socket);
        return;
      }
      this.webSockets.add(socket);
      socket.once('close', () => this.webSockets.delete(socket));
      routeWebSocketUpgrade(this.app, req, socket, head);
    });

    httpServer.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        this.error(`Port ${server?.port ?? 'unknown'} is already in use`, err);
      } else {
        this.error('Server failed to start', err);
      }
      throw err;
    });

    this.httpServer = httpServer;
    this.requestDrain = requestDrain;
    return httpServer;
  }

  /**
   * Stop the way a deployment expects: keep serving for `delayMs` while load
   * balancers may still route here, then refuse new connections and let
   * in-flight requests finish for up to `graceMs`, and only then release the
   * schema listener, Graphile handlers and pools. `GraphQLServer()` calls this
   * on SIGTERM and SIGINT.
   */
  async shutdown({ delayMs, graceMs }: ShutdownTimings): Promise<void> {
    if (delayMs > 0) {
      await new Promise<void>(resolve => setTimeout(resolve, delayMs));
    }
    if (this.requestDrain) {
      const { abandoned } = await this.requestDrain.drain(graceMs);
      if (abandoned > 0) {
        log.warn(`Closed the connections of ${abandoned} request(s) still running after ${graceMs} ms`);
      }
    }
    await this.close({ closeCaches: true });
  }

  async flush(databaseId: string): Promise<void> {
    await flushService(this.opts, databaseId);
  }

  getPool(): Pool {
    return servedDatabasePool(this.opts);
  }

  addEventListener(): void {
    if (this.shuttingDown || this.listenClient || this.listenerConnecting || this.listenerRetry) return;
    this.listenerConnecting = true;
    const attempt = ++this.listenerAttempt;
    this.getPool().connect((err, client, release) => {
      if (attempt !== this.listenerAttempt) {
        release?.(true);
        return;
      }
      this.listenerConnecting = false;
      this.listenForChanges(err, client, release);
    });
  }

  private retryListener(): void {
    if (this.shuttingDown || this.listenerRetry) return;
    this.listenerRetry = setTimeout(() => {
      this.listenerRetry = null;
      this.addEventListener();
    }, LISTENER_RETRY_MS);
    this.listenerRetry.unref();
  }

  listenForChanges(err: Error | null, client: PoolClient, release: (destroy?: boolean) => void): void {
    if (err) {
      this.error('Error connecting with notify listener', err);
      this.retryListener();
      return;
    }
    if (this.shuttingDown || this.listenClient) {
      release(true);
      return;
    }

    this.listenClient = client;
    this.listenRelease = release;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const onError = (error: Error) => this.dropListener(client, 'Error with database notify listener', error);
    const onEnd = () => this.dropListener(client, 'Database notify listener ended');
    const onNotification = ({ channel, payload }: Notification) => {
      if (channel === 'schema:update' && payload) {
        log.info('schema:update', payload);
        void this.flush(payload).catch((error) => {
          // A failed routing lookup must not leave an unhandled rejection or
          // retain services whose targeted invalidation did not finish.
          flushAllServices();
          this.error('Failed to flush schema:update; invalidated all services', error);
        });
      }
    };

    // Register before querying: an unhandled Client error terminates Node.
    client.on('error', onError);
    client.on('end', onEnd);
    client.on('notification', onNotification);
    this.listenerCleanup = () => {
      clearTimeout(heartbeat);
      clearTimeout(deadline);
      client.removeListener('error', onError);
      client.removeListener('end', onEnd);
      client.removeListener('notification', onNotification);
    };

    const query = (sql: string, onSuccess: () => void): void => {
      // Destroy a stalled session; a query timeout alone can leave it stuck
      // in pg's queue and cannot establish that LISTEN is still working.
      deadline = setTimeout(() => {
        this.dropListener(client, 'Database notify listener query timed out');
      }, LISTENER_QUERY_TIMEOUT_MS);
      deadline.unref();
      void client.query(sql).then(() => {
        if (this.listenClient !== client) return;
        clearTimeout(deadline);
        onSuccess();
      }).catch((error) => this.dropListener(client, 'Database notify listener query failed', error));
    };
    const scheduleHeartbeat = (): void => {
      heartbeat = setTimeout(() => query('SELECT 1', scheduleHeartbeat), LISTENER_HEARTBEAT_MS);
      heartbeat.unref();
    };
    query('LISTEN "schema:update"', () => {
      // Subscribe first, then invalidate: notifications missed during the gap
      // will never be replayed, and builds started before recovery are stale.
      flushAllServices();
      this.log('connected and listening for changes; invalidated all services');
      scheduleHeartbeat();
    });
  }

  private dropListener(client: PoolClient, message: string, err?: unknown): void {
    if (this.listenClient !== client) return;
    this.releaseListener();
    if (this.shuttingDown) return;
    this.error(message, err);
    this.retryListener();
  }

  private releaseListener(): void {
    const release = this.listenRelease;
    this.listenClient = null;
    this.listenRelease = null;
    this.listenerCleanup?.();
    this.listenerCleanup = null;
    // This is a dedicated long-lived session. Destroy it on failure/shutdown;
    // never return a broken or still-subscribed session to the query pool.
    release?.(true);
  }

  async removeEventListener(): Promise<void> {
    ++this.listenerAttempt;
    this.listenerConnecting = false;
    if (this.listenerRetry) clearTimeout(this.listenerRetry);
    this.listenerRetry = null;
    this.releaseListener();
  }

  async close(opts: { closeCaches?: boolean } = {}): Promise<void> {
    const { closeCaches = false } = opts;
    // Concurrent callers share one teardown, so a later request to close the
    // process-wide caches cannot overtake the release of this server's own
    // listener, recorder and HTTP server.
    if (!this.closing) this.closing = this.releaseResources();
    let failed = false;
    let failure: unknown;
    try {
      await this.closing;
    } catch (error) {
      failed = true;
      failure = error;
    }
    // Attempt cache and pool cleanup even when releasing the server failed.
    if (closeCaches) {
      await Server.closeCaches({ closePools: true });
    }
    if (failed) throw failure;
  }

  /**
   * Release what this server owns. Every step is attempted even when an
   * earlier one fails, so the HTTP listener is closed before the caches and
   * pools are; failures are reported together at the end.
   */
  private async releaseResources(): Promise<void> {
    this.shuttingDown = true;
    const failures: unknown[] = [];
    const attempt = async (step: () => Promise<void> | void): Promise<void> => {
      try {
        await step();
      } catch (error) {
        failures.push(error);
      }
    };
    await attempt(() => this.removeEventListener());
    await attempt(async () => {
      const recorder = this.refusalRecorder;
      if (!recorder) return;
      installRefusalRecorder(null);
      this.refusalRecorder = null;
      await recorder.stop();
    });
    await attempt(async () => {
      const sampler = this.debugSampler;
      if (!sampler) return;
      this.debugSampler = null;
      await sampler.stop();
    });
    await attempt(async () => {
      // A shutdown is draining: let its requests finish (within its grace
      // period) before the caches and pools close under them.
      const draining = this.requestDrain?.drained;
      if (draining) {
        await draining;
        return;
      }
      if (!this.httpServer?.listening) return;
      for (const socket of this.webSockets) socket.destroy();
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()));
    });
    await attempt(() => closeDebugDatabasePools());
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, 'Server cleanup failed');
  }

  static async closeCaches(opts: { closePools?: boolean } = {}): Promise<void> {
    const { closePools = false } = opts;
    svcCache.clear();
    // Use closeAllCaches to properly await async disposal of PostGraphile instances
    // before closing pg pools - this ensures all connections are released
    if (closePools) {
      await closeAllCaches();
    } else {
      graphileCache.clear();
    }
  }

  log(text: string): void {
    log.info(text);
  }

  error(text: string, err?: unknown): void {
    log.error(text, err);
  }
}

export { Server };
