import './types'; // for Request type

import { ConstructiveError, errors, format } from '@constructive-io/errors';
import type { ComputeConfig } from '@constructive-io/express-context';
import {
  ConcurrencyLimiter,
  DEFAULT_REQUEST_PROTECTION,
  protectionPgSettings,
  readOnlyPgSettings
} from '@constructive-io/express-context';
import type { ConstructiveOptions, GraphileBuildLimits } from '@constructive-io/graphql-types';
import { graphileBuildLimitDefaults, serverWebSocketDefaults } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { parse as parseAcceptLanguage } from 'accept-language-parser';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  cacheGraphileInstance,
  createGraphileInstance,
  disposeUncachedEntry,
  graphileCache,
  type GraphileCacheEntry
} from 'graphile-cache';
import type { GraphileConfig } from 'graphile-config';
import { createFunctionBindingsPlugin } from 'graphile-function-bindings';
import { FunctionFromSourcePreset } from 'graphile-function-source';
import {
  createConstructivePreset,
  createGrafastCacheLimitsPreset
} from 'graphile-settings';
import { getOperationAST, GraphQLError, parse } from 'graphql';
import type { IncomingMessage } from 'http';
import { getPgEnvOptions } from 'pg-env';

import { isGraphqlObservabilityEnabled } from '../diagnostics/observability';
import errorPage404Message from '../errors/404-message';
import { HandlerCreationError } from '../errors/api-errors';
import { DATABASE_RETRY_AFTER_SECONDS, isDatabaseUnavailableError } from '../errors/database-availability';
import { respondWithGraphQLError } from '../errors/graphql-response';
import { AuthCookiePlugin } from '../plugins/auth-cookie-plugin';
import { createCaptchaPlugin } from '../plugins/captcha-plugin';
import { DatabaseConnectionLossPlugin } from '../plugins/database-connection-loss-plugin';
import { createErrorEventsPlugin } from '../plugins/error-events-plugin';
import { GraphqlRequestSummaryPlugin } from '../plugins/graphql-request-summary-plugin';
import { OwnerHandoffPlugin } from '../plugins/owner-handoff-plugin';
import { RequestProtectionPlugin } from '../plugins/request-protection-plugin';
import { createStepUpProofPlugin } from '../plugins/step-up-proof-plugin';
import { WebauthnPlugin } from '../plugins/webauthn-plugin';
import { recordRefusal } from '../refusals/recorder';
import type { ApiOptions, DatabaseSettings } from '../types';
import { getApiConfig, isApiError } from './api';
import { generationOf, SERVICE_CHANGING_RETRY_AFTER_SECONDS } from './cache-generation';
import { readDatabaseEndpoints } from './database-endpoints';
import { formatError, logInternalError } from './format-error';
import { makeIntrospectionWiring } from './graphile-introspection';
import { observeGraphileBuild } from './observability/graphile-build-stats';
import { IdleReleasingPgSubscriber } from './pg-subscriber';
import { isCurrentPlacement } from './placement';
import { activeRoutingPool } from './routing';
import type { ClosableWebSocket } from './websocket';
import {
  authenticatedWebSocketRequest,
  forwardWebSocketUpgrade,
  rememberWebSocket,
  restartSubscribedSockets,
  watchWebSocketCredentials
} from './websocket';

// =============================================================================
// Single-Flight Pattern: In-Flight Tracking
// =============================================================================

/**
 * Tracks in-flight handler creation promises to prevent duplicate creations.
 * When multiple concurrent requests arrive for the same cache key, only the
 * first request creates the handler while others wait on the same promise.
 */
const creating = new Map<string, Promise<GraphileCacheEntry>>();

/**
 * Returns the number of currently in-flight handler creation operations.
 * Useful for monitoring and debugging.
 */
export function getInFlightCount(): number {
  return creating.size;
}

/**
 * Returns the cache keys for all currently in-flight handler creation operations.
 * Useful for monitoring and debugging.
 */
export function getInFlightKeys(): string[] {
  return [...creating.keys()];
}

/**
 * Clears the in-flight map. Used for testing purposes.
 */
export function clearInFlightMap(): void {
  creating.clear();
}

// =============================================================================
// Build Slots: bounded concurrent handler builds
// =============================================================================

/**
 * Bounds distinct handler builds across the process. Coalesced requests share
 * one build and one slot. Every build introspects through the served pool, so
 * one process-wide key bounds what that pool has to absorb.
 */
const buildSlots = new ConcurrencyLimiter();
const BUILD_SLOTS = 'graphile-build';

/**
 * Returns how many handler builds hold a slot and how many wait for one.
 * Useful for monitoring and debugging.
 */
export function getBuildSlotStats(): { active: number; queued: number } {
  return { active: buildSlots.activeFor(BUILD_SLOTS), queued: buildSlots.queuedFor(BUILD_SLOTS) };
}

/**
 * The retryable refusals this middleware answers with 503: a build that could
 * not get a slot or whose service kept changing under it, and a build that
 * could not reach the database.
 */
/**
 * The field name of a graphile-build naming conflict: two fields of one name on
 * a type. No retry gets past it, so the client is told which name to change.
 */
const namingConflictOf = (error: unknown): string | null =>
  (error instanceof Error &&
    /^A naming conflict has occurred - two entities have tried to define the same key '([^']+)'/.exec(
      error.message
    )?.[1]) ||
  null;

const RETRYABLE_REFUSALS = new Set(['SCHEMA_BUILD_UNAVAILABLE', 'SERVICE_UNAVAILABLE']);
const isRetryableRefusal = (error: unknown): error is ConstructiveError =>
  error instanceof ConstructiveError && RETRYABLE_REFUSALS.has(error.code);

/**
 * Seconds for a `Retry-After` header: the configured wait, from one second to
 * a minute. By the end of the wait every queued build has started or been
 * refused, so the queue has turned over. The ceiling keeps a long configured
 * wait from asking clients to stay away for hours; admission control's queue
 * wait, and so its `Retry-After`, has the same ceiling.
 */
const MAX_RETRY_AFTER_SECONDS = 60;
const retryAfterSeconds = (ms: number): string =>
  String(Math.min(Math.max(Math.ceil(ms / 1000), 1), MAX_RETRY_AFTER_SECONDS));

const log = new Logger('graphile');
const reqLabel = (req: Request): string => (req.requestId ? `[${req.requestId}]` : '[req]');

const requestLanguages = (header: string | string[] | undefined): string[] | undefined => {
  const value = (Array.isArray(header) ? header.join(',') : header ?? '')
    .replace(/\s*;\s*/g, ';').replace(/\s*=\s*/g, '=');
  const preferences = parseAcceptLanguage(value);
  const languages = preferences
    .filter(({ code, quality }) => code !== '*' && quality > 0 && quality <= 1)
    .map(({ code, script, region }) => [code, script, region].filter(Boolean)
      .map((subtag, index) => {
        if (index === 0) return subtag.toLowerCase();
        if (/^[a-z]{4}$/i.test(subtag)) return subtag[0].toUpperCase() + subtag.slice(1).toLowerCase();
        if (/^(?:[a-z]{2}|[0-9]{3})$/i.test(subtag)) return subtag.toUpperCase();
        return subtag.toLowerCase();
      }).join('-'));
  if (languages.length) return [...new Set(languages)];
  return preferences.length && !preferences.some(({ code, quality }) => code === '*' && quality > 0)
    ? [] : undefined;
};

export const isGraphiqlEnabled = (
  graphileOptions?: ConstructiveOptions['graphile'],
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean => graphileOptions?.graphiql ?? nodeEnv !== 'production';

/**
 * When PostgreSQL drops the connection a handler's subscriptions listen on,
 * have their clients reconnect and subscribe again. `handler` is looked up at
 * that moment: the preset exists before the handler built from it.
 */
const resubscribeWhenInterrupted = (
  preset: GraphileConfig.Preset,
  key: string,
  handler: () => GraphileCacheEntry | undefined
): void => {
  for (const { pgSubscriber } of preset.pgServices ?? []) {
    if (!(pgSubscriber instanceof IdleReleasingPgSubscriber)) continue;
    pgSubscriber.onInterrupted = () => {
      const entry = handler();
      if (!entry) return;
      const closed = restartSubscribedSockets(entry);
      log.warn(
        `PostGraphile[${key}] lost the PostgreSQL connection its subscriptions listen on; ` +
          `closed ${closed} WebSocket(s) so their clients subscribe again`
      );
    };
  }
};

/**
 * Build a PostGraphile v5 preset for a tenant.
 *
 * When `databaseSettings` are available the flags are forwarded to
 * `createConstructivePreset()` which conditionally includes each
 * plugin preset.  Without settings the default preset is used
 * (everything on except aggregates).
 */
const buildPreset = (
  pool: import('pg').Pool,
  schemas: string[],
  anonRole: string,
  roleName: string,
  introspectionRole: string | undefined,
  graphileOptions: ConstructiveOptions['graphile'],
  databaseSettings?: DatabaseSettings,
  apiId?: string,
  compute?: ComputeConfig,
  webauthn?: boolean,
  platform?: boolean,
  serverOptions: ConstructiveOptions = {}
): GraphileConfig.Preset => {
  const introspection = makeIntrospectionWiring(pool, schemas, graphileOptions, introspectionRole);
  const configuredPreset = graphileOptions?.preset ?? {};
  const credentialRecheckMs =
    serverOptions.server?.websockets?.credentialRecheckMs ?? serverWebSocketDefaults.credentialRecheckMs;
  const grafastCachePreset = createGrafastCacheLimitsPreset(graphileOptions?.grafastCache);
  return {
    ...configuredPreset,
    extends: [
      createConstructivePreset(databaseSettings),
      // Only on the platform database's own APIs: a tenant never authors
      // functions through these mutations.
      ...(platform ? [FunctionFromSourcePreset] : []),
      ...(graphileOptions?.extends ?? []),
      ...(configuredPreset.extends ?? []),
      ...(Object.keys(grafastCachePreset).length > 0
        ? [grafastCachePreset]
        : [])
    ],
    plugins: [
      ...(configuredPreset.plugins ?? []),
      ...introspection.plugins,
      GraphqlRequestSummaryPlugin,
      AuthCookiePlugin,
      RequestProtectionPlugin,
      createCaptchaPlugin(serverOptions.captcha),
      createStepUpProofPlugin(serverOptions.captcha),
      DatabaseConnectionLossPlugin,
      createErrorEventsPlugin(pool),
      {
        name: 'WebSocketSubscriptionOnlyPlugin',
        version: '0.0.0',
        grafserv: {
          middleware: {
            async onSubscribe(next, event) {
              const extra = event.ctx.extra as { request: Request; socket: ClosableWebSocket };
              const req = extra.request;
              rememberWebSocket(req, extra.socket);
              const limit = (req.requestProtection ?? DEFAULT_REQUEST_PROTECTION).maxRequestBytes;
              const bytes = Buffer.byteLength(JSON.stringify(event.message.payload), 'utf8');
              if (bytes > limit) {
                recordRefusal(req, 'request_too_large');
                const error = errors.REQUEST_TOO_LARGE({ bytes, limit });
                return [new GraphQLError(error.message, { extensions: error.toExtensions() })];
              }
              let document;
              try {
                document = parse(event.message.payload.query);
              } catch (error) {
                if (error instanceof GraphQLError) return [error];
                throw error;
              }
              const operation = getOperationAST(document, event.message.payload.operationName);
              if (operation?.operation !== 'subscription') {
                return [new GraphQLError('WebSocket transport only accepts subscriptions', {
                  nodes: operation ?? document,
                  extensions: { code: 'BAD_USER_INPUT' }
                })];
              }
              const result = await next();
              if (result && !Array.isArray(result)) {
                const refreshed = (result as { requestContext?: { ws?: { request?: Request } } }).requestContext?.ws?.request;
                const refreshedLimit = (refreshed?.requestProtection ?? DEFAULT_REQUEST_PROTECTION).maxRequestBytes;
                if (refreshed && bytes > refreshedLimit) {
                  recordRefusal(refreshed, 'request_too_large');
                  const error = errors.REQUEST_TOO_LARGE({ bytes, limit: refreshedLimit });
                  return [new GraphQLError(error.message, { extensions: error.toExtensions() })];
                }
              }
              return result;
            }
          }
        }
      },
      // Only when the tenant provisioned the WebAuthn module; the policy
      // itself is read per request from `req.api.webauthnSettings`.
      ...(webauthn ? [WebauthnPlugin] : []),
      // planning#2511: the platform's passwordless owner hand-off. Registered
      // only on the platform database's own APIs — a tenant must never mint a
      // session into another tenant.
      ...(platform ? [OwnerHandoffPlugin] : []),
      // Only registered when the compute module is provisioned for this
      // database — all schema/table names come from the constructive
      // metaschema (express-context compute module loader); the plugin has
      // no fallbacks or discovery of its own.
      ...(apiId && compute?.modules.length
        ? [
          createFunctionBindingsPlugin({
            apiId,
            modules: compute.modules.map((m) => ({
              computeSchema: m.schemaName,
              bindingsTable: m.bindingsTableName,
              definitionsTable: m.definitionsTableName,
              invocationsSchema: m.invocationsSchemaName,
              invocationsTable: m.invocationsTableName,
              invocationsEntityField: m.invocationsEntityField
            }))
          })
        ]
        : [])
    ],
    pgServices: [introspection.pgService],
    gather: {
      ...configuredPreset.gather,
      pgMultipassIntrospection: introspection.pgMultipassIntrospection
    },
    grafserv: {
      websockets: databaseSettings?.enableRealtime === true,
      graphqlPath: '/graphql',
      graphiqlPath: '/graphiql',
      graphiql: isGraphiqlEnabled(graphileOptions),
      graphiqlOnGraphQLGET: false,
      maskError: formatError
    },
    grafast: {
      explain: graphileOptions?.explain === true,
      context: async (requestContext: Partial<Grafast.RequestContext>) => {
      // In grafserv/express/v4, the request is available at requestContext.expressv4.req
        const ws = (requestContext as {
          ws?: {
            request: IncomingMessage;
            socket?: ClosableWebSocket;
            normalizedConnectionParams?: Record<string, unknown>;
          };
        }).ws;
        const upgradeRequest = ws?.request;
        const req = ws
          ? await authenticatedWebSocketRequest(ws.request, ws.normalizedConnectionParams, serverOptions)
          : (requestContext as { expressv4?: { req?: Request } })?.expressv4?.req;
        if (ws && req) {
          ws.request = req;
          // Claims are fixed for the life of a subscription; keep checking that
          // the socket's credentials are still accepted.
          if (upgradeRequest && ws.socket && req.token?.user_id) {
            const params = ws.normalizedConnectionParams;
            watchWebSocketCredentials(
              upgradeRequest,
              ws.socket,
              () => authenticatedWebSocketRequest(upgradeRequest, params, serverOptions),
              credentialRecheckMs
            );
          }
        }
        const langCodes = requestLanguages(req?.headers?.['accept-language']);
        const routedDatabaseId = req?.api?.databaseId;
        const readMetaApis = routedDatabaseId
          ? () => readDatabaseEndpoints(activeRoutingPool(serverOptions), routedDatabaseId)
          : undefined;
        const context: Record<string, string> = {};

        // Timeouts travel with the transaction as GUCs, so they bound the work
        // this request can do inside PostgreSQL whatever the plan turns out to
        // be. Resolved per request (not baked into the cached preset) so a
        // tenant lowering a timeout takes effect on the next request.
        const timeouts = protectionPgSettings(req?.requestProtection ?? DEFAULT_REQUEST_PROTECTION);

        if (req) {
          if (req.databaseId) {
            context['jwt.claims.database_id'] = req.databaseId;
          }
          // API provenance — which API surface this request arrived through.
          // Derived server-side by resolving the hostname through the scoped
          // routing plane (resolve_route -> api_id); never taken from
          // client-supplied headers, body, or token payload.
          if (req.api?.apiId) {
            context['jwt.claims.api_id'] = req.api.apiId;
          }
          if (req.clientIp) {
            context['jwt.claims.ip_address'] = req.clientIp;
          }
          if (req.get('origin')) {
            context['jwt.claims.origin'] = req.get('origin') as string;
          }
          if (req.get('User-Agent')) {
            context['jwt.claims.user_agent'] = req.get('User-Agent') as string;
          }
          if (req.deviceToken) {
            context['jwt.claims.device_token'] = req.deviceToken;
          }

          if (req.token?.user_id) {
            const pgSettings: Record<string, string> = {
              ...timeouts,
              role: roleName,
              'jwt.claims.token_id': req.token.id,
              'jwt.claims.user_id': req.token.user_id,
              ...context
            };

            if (req.token.session_id) {
              pgSettings['jwt.claims.session_id'] = req.token.session_id;
            }
            if (req.token.root_session_id) {
              pgSettings['jwt.claims.root_session_id'] = req.token.root_session_id;
            }
            if (req.token.parent_session_id) {
              pgSettings['jwt.claims.parent_session_id'] = req.token.parent_session_id;
            }
            if (req.token.intent) {
              pgSettings['jwt.claims.intent'] = req.token.intent;
            }

            // Propagate credential metadata as JWT claims so PG functions
            // can read them via current_setting('jwt.claims.access_level') etc.
            if (req.token.access_level) {
              pgSettings['jwt.claims.access_level'] = req.token.access_level;
            }
            if (req.token.kind) {
              pgSettings['jwt.claims.kind'] = req.token.kind;
            }

            // Principal identity — always set; equals user_id for human sessions
            pgSettings['jwt.claims.principal_id'] = req.token.principal_id || req.token.user_id;

            // A read_only credential's transaction is read-only.
            Object.assign(pgSettings, readOnlyPgSettings(req.token));

            if (req.requestId) {
              pgSettings['request.id'] = req.requestId;
            }

            return { pgSettings, langCodes, constructive: req.constructive, readMetaApis };
          }

          // Private (in-cluster) surface: there is no token — identity
          // arrives on the trusted internal X-* headers stamped by the
          // dispatching worker/sync gateway (the same vocabulary as
          // X-Database-Id above). Map it into per-request claims so writes
          // made through this surface carry actor attribution. Never applied
          // on the public surface, where client-supplied identity headers
          // must not assert identity.
          const headerActorId = req.get('X-Actor-Id');
          if (req.api?.isPublic === false && headerActorId) {
            req.authMode = 'header';
            const pgSettings: Record<string, string> = {
              ...timeouts,
              role: roleName,
              'jwt.claims.user_id': headerActorId,
              'jwt.claims.principal_id': headerActorId,
              ...context
            };
            // The entity pair travels together: the tenant's writers reject an
            // entity id whose type they cannot interpret (`ENTITY_TYPE_REQUIRED`).
            const headerEntityId = req.get('X-Entity-Id');
            const headerEntityType = req.get('X-Entity-Type');
            if (headerEntityId) {
              pgSettings['jwt.claims.entity_id'] = headerEntityId;
            }
            if (headerEntityType) {
              pgSettings['jwt.claims.entity_type'] = headerEntityType;
            }
            const headerOrganizationId = req.get('X-Organization-Id');
            if (headerOrganizationId) {
              pgSettings['jwt.claims.organization_id'] = headerOrganizationId;
            }
            if (req.requestId) {
              pgSettings['request.id'] = req.requestId;
            }
            return { pgSettings, langCodes, constructive: req.constructive, readMetaApis };
          }
        }

        // No actor to name, so the tenant database the request addresses carries
        // the attribution — the same rule the sync gateway applies to a request
        // that arrives without a credential. Without it the tenant's own writers
        // refuse the work an anonymous request legitimately does
        // (`ATTRIBUTION_REQUIRED`), so a public mutation cannot enqueue a job.
        const anonSettings: Record<string, string> = {
          ...timeouts,
          role: anonRole,
          ...context
        };
        if (req?.databaseId) {
          anonSettings['jwt.claims.entity_id'] = req.databaseId;
          anonSettings['jwt.claims.entity_type'] = 'database';
        }
        if (req?.requestId) {
          anonSettings['request.id'] = req.requestId;
        }

        return {
          pgSettings: anonSettings,
          langCodes,
          constructive: req?.constructive,
          readMetaApis
        };
      }
    }
  };
};

/**
 * The service entry a handler build read was evicted while the build ran (a
 * schema change flushes the service as it lands). The handler is released, and
 * the request resolves its service again rather than failing.
 */
class ServiceInvalidatedError extends Error {
  readonly cacheKey: string;
  constructor(key: string) {
    // The key stays out of the message, which can reach the client.
    super('the service was invalidated while its handler was being built');
    this.name = 'ServiceInvalidatedError';
    this.cacheKey = key;
  }
}

/**
 * A client sees the failure, not the service cache key (a hostname, or the
 * database id and schemas of a header-routed request): the key and any cause
 * stay in the log and in the error's context.
 */
const handlerFailure = (reason: string, context: Record<string, unknown>) =>
  new HandlerCreationError(`Failed to create handler for this API: ${reason}`, context);

/**
 * How many times one request resolves its service. A request that starts a
 * handler build just before a schema change's flush resolves once more; a
 * service that keeps changing past that (a new database whose post-provision
 * jobs are still writing its routes) is refused as retryable. The request
 * holds no more builds: the client's retry arrives after the changes settle.
 */
const MAX_SERVICE_RESOLUTIONS = 3;
const handlerPlacements = new WeakMap<GraphileCacheEntry, NonNullable<Request['api']>>();

const handlerMatchesPlacement = (entry: GraphileCacheEntry, api: NonNullable<Request['api']>): boolean => {
  const placement = handlerPlacements.get(entry);
  if (api.placementGeneration === undefined) return placement === undefined;
  return placement?.databaseId === api.databaseId &&
    placement?.placementGeneration === api.placementGeneration && placement?.tenantPool === api.tenantPool;
};

export const graphile = (opts: ConstructiveOptions): RequestHandler => {
  const observabilityEnabled = isGraphqlObservabilityEnabled(opts.server?.host);
  const configuredLimits = opts.graphile?.buildLimits;
  const buildLimits: Required<GraphileBuildLimits> = {
    concurrency: configuredLimits?.concurrency ?? graphileBuildLimitDefaults.concurrency,
    queueMax: configuredLimits?.queueMax ?? graphileBuildLimitDefaults.queueMax,
    queueWaitMs: configuredLimits?.queueWaitMs ?? graphileBuildLimitDefaults.queueWaitMs
  };

  /** A cached, coalesced or newly built handler for one resolution of the service. */
  const handlerFor = async (
    req: Request,
    api: NonNullable<Request['api']>,
    key: string,
    label: string
  ): Promise<GraphileCacheEntry> => {
    // Guard against a flush landing between API resolution (or resolveAgain)
    // and handler creation.
    if (req.apiGeneration !== undefined && req.apiGeneration !== generationOf(key)) {
      throw new ServiceInvalidatedError(key);
    }
    const { anonRole, roleName, schema } = api;
    const databaseLabel = api.databaseId ?? 'none';
    const schemaLabel = schema?.join(',') || 'unknown';

    // =========================================================================
    // Phase A: Cache Check (fast path)
    // =========================================================================
    const cached = graphileCache.get(key);
    if (cached && handlerMatchesPlacement(cached, api)) {
      log.debug(`${label} PostGraphile cache hit key=${key} databaseId=${databaseLabel} schemas=${schemaLabel}`);
      return cached;
    }
    if (cached) graphileCache.delete(key);

    log.debug(`${label} PostGraphile cache miss key=${key} databaseId=${databaseLabel} schemas=${schemaLabel}`);

    // =========================================================================
    // Phase B: In-Flight Check (single-flight coalescing)
    // =========================================================================
    const inFlight = creating.get(key);
    if (inFlight) {
      log.debug(`${label} Coalescing request for PostGraphile[${key}] - waiting for in-flight creation`);
      try {
        return await inFlight;
      } catch (error) {
        // The service this waiter resolved is gone too: resolve it again.
        if (error instanceof ServiceInvalidatedError) throw error;
        // Retrying a build that could not start, or could not reach the
        // database, only adds load to what refused it: answer every waiter.
        if (isRetryableRefusal(error)) throw error;
        log.warn(`${label} Coalesced request failed for PostGraphile[${key}], retrying`, error);
        // Fall through to Phase C to retry creation
      }
    }

    // =========================================================================
    // Phase C: Create New Handler (first request for this key)
    // =========================================================================

    // Re-check cache after coalesced request failure (another retry may have succeeded)
    const recheckedCache = graphileCache.get(key);
    if (recheckedCache && handlerMatchesPlacement(recheckedCache, api)) {
      log.debug(`${label} PostGraphile cache hit on re-check key=${key}`);
      return recheckedCache;
    }
    if (recheckedCache) graphileCache.delete(key);

    // Re-check in-flight map (another retry may have started creation)
    const retryInFlight = creating.get(key);
    if (retryInFlight) {
      log.debug(`${label} Re-coalescing request for PostGraphile[${key}]`);
      return await retryInFlight;
    }

    log.info(
      `${label} Building PostGraphile v5 handler key=${key} databaseId=${databaseLabel} schemas=${schemaLabel} role=${roleName} anon=${anonRole}`
    );

    const pool = api.tenantPool;

    const startedUnder = generationOf(key);
    const buildHandler = async (): Promise<GraphileCacheEntry> => {
      const compute = api.apiId ? await req.constructive?.useModule('compute') : undefined;
      const platform = api.databaseId ? await req.constructive?.useModule('platform') : undefined;
      const preset = buildPreset(
        pool,
        schema || [],
        anonRole,
        roleName,
        opts.api?.introspectionRole,
        opts.graphile,
        api.databaseSettings,
        api.apiId,
        compute,
        Boolean(api.webauthnSettings),
        platform?.platform,
        opts
      );
      let handler: GraphileCacheEntry | undefined;
      resubscribeWhenInterrupted(preset, key, () => handler);
      const instance = await observeGraphileBuild(
        {
          cacheKey: key,
          serviceKey: key,
          databaseId: api.databaseId ?? null
        },
        () => createGraphileInstance({
          preset,
          cacheKey: key,
          database: api.placementDatabase ?? getPgEnvOptions(opts.pg).database,
          realtimeSchema: api.realtimeModule?.schemaName,
          enableRealtime: api.databaseSettings?.enableRealtime
        }),
        { enabled: observabilityEnabled }
      );
      handler = instance;
      // The service entry this build read was evicted while it ran: the
      // handler describes a service that may no longer exist, so it is
      // released rather than admitted, and the requests resolve it again.
      if (generationOf(key) !== startedUnder ||
          (api.placementGeneration !== undefined && !isCurrentPlacement(opts, api))) {
        try {
          await disposeUncachedEntry(instance);
        } catch (error) {
          log.warn(`Releasing the discarded PostGraphile[${key}] failed`, error);
        }
        throw new ServiceInvalidatedError(key);
      }
      // Admission is part of the shared promise: a handler the cache rejects
      // has been released, so coalesced waiters must not be handed it.
      if (api.placementGeneration !== undefined) handlerPlacements.set(instance, api);
      await cacheGraphileInstance(key, instance);
      return instance;
    };

    // Register the creation promise before any asynchronous preset work so
    // concurrent requests coalesce while optional plugin modules load.
    const creationPromise = (async () => {
      const slot = await buildSlots.acquire(BUILD_SLOTS, {
        limit: buildLimits.concurrency,
        queueLimit: buildLimits.queueMax,
        queueWaitMs: buildLimits.queueWaitMs
      });
      if (!slot.granted) {
        log.warn(
          `${label} PostGraphile[${key}] build refused: ${slot.refusal} after ${slot.queuedMs}ms ` +
            `(concurrency=${buildLimits.concurrency} queueMax=${buildLimits.queueMax})`
        );
        throw errors.SCHEMA_BUILD_UNAVAILABLE();
      }
      try {
        // The service changed while this build waited for a slot: the handler
        // would be discarded at admission, so the requests resolve it again now.
        if (generationOf(key) !== startedUnder) throw new ServiceInvalidatedError(key);
        return await buildHandler();
      } catch (error) {
        // The database was unreachable or dropped the connection: nothing about
        // the request has to change for a later attempt to succeed, so every
        // request waiting on this build is told to retry instead of rebuilding.
        if (isDatabaseUnavailableError(error)) {
          const cause = error instanceof Error ? error.message : String(error);
          log.warn(`${label} PostGraphile[${key}] build could not reach the database: ${cause}`);
          throw errors.SERVICE_UNAVAILABLE();
        }
        throw error;
      } finally {
        slot.release();
      }
    })();
    creating.set(key, creationPromise);

    try {
      const instance = await creationPromise;
      log.info(`${label} Cached PostGraphile v5 handler key=${key} databaseId=${databaseLabel}`);
      return instance;
    } catch (error) {
      if (error instanceof ServiceInvalidatedError || isRetryableRefusal(error)) throw error;
      log.error(`${label} Failed to create PostGraphile[${key}]:`, error);
      const conflict = namingConflictOf(error);
      if (conflict) throw errors.SCHEMA_NAME_CONFLICT({ name: conflict });
      const cause = error instanceof Error ? error.message : String(error);
      throw handlerFailure(cause, { cacheKey: key, cause });
    } finally {
      // Clean up this build's in-flight entry, never a newer build's.
      if (creating.get(key) === creationPromise) creating.delete(key);
    }
  };

  return async (req: Request, res: Response, next: NextFunction) => {
    const label = reqLabel(req);
    let serviceKeptChanging = false;
    try {
      let api = req.api;
      if (!api) {
        log.error(`${label} Missing API info`);
        respondWithGraphQLError(res, errors.INTERNAL_FAILURE({ details: 'Missing API info' }));
        return;
      }
      const key = req.svc_key;
      if (!key) {
        log.error(`${label} Missing service cache key`);
        respondWithGraphQLError(
          res,
          errors.INTERNAL_FAILURE({ details: 'Missing service cache key' })
        );
        return;
      }

      const resolveAgain = async (
        reason: 'before-build' | 'during-build'
      ): Promise<NonNullable<Request['api']> | null> => {
        // Authentication and request context were established on the old tenant.
        if (opts.routerPg?.placementRouting === true) {
          serviceKeptChanging = true;
          throw errors.SCHEMA_BUILD_UNAVAILABLE();
        }
        log.info(
          reason === 'before-build'
            ? `${label} Service ${key} changed before its handler was built; resolving it again`
            : `${label} Service ${key} changed while its handler was being built; resolving it again`
        );
        let resolved: Awaited<ReturnType<typeof getApiConfig>>;
        try {
          resolved = await getApiConfig(opts as ApiOptions, req);
        } catch (resolveError) {
          if (isDatabaseUnavailableError(resolveError)) {
            const cause = resolveError instanceof Error ? resolveError.message : String(resolveError);
            log.warn(`${label} Resolving service ${key} again could not reach the database: ${cause}`);
            throw errors.SERVICE_UNAVAILABLE();
          }
          if (resolveError instanceof ConstructiveError && resolveError.code === 'SCHEMA_BUILD_UNAVAILABLE') {
            log.warn(`${label} Service ${key} kept changing while resolving it again; asking the client to retry`);
            serviceKeptChanging = true;
            throw resolveError;
          }
          log.error(`${label} Resolving service ${key} again failed`, resolveError);
          throw handlerFailure('the service could not be resolved again', { cacheKey: key });
        }
        // Gone meanwhile: answer as the api middleware answers a fresh request for it.
        if (!resolved || isApiError(resolved)) {
          log.info(`${label} Service ${key} no longer resolves`);
          res
            .status(404)
            .send(errorPage404Message('API not found', isApiError(resolved) ? resolved.errorHtml : undefined));
          return null;
        }
        req.api = resolved;
        req.databaseId = resolved.databaseId;
        return resolved;
      };

      // Authentication and other middleware may await between API resolution
      // and handler creation. Refresh a pre-flush resolution once before
      // entering the build loop so an upstream flush does not spend one of the
      // handler build attempts.
      if (req.apiGeneration !== undefined && req.apiGeneration !== generationOf(key)) {
        const refreshed = await resolveAgain('before-build');
        if (!refreshed) return;
        api = refreshed;
      }

      for (let resolution = 1; ; resolution++) {
        let instance: GraphileCacheEntry;
        try {
          instance = await handlerFor(req, api, key, label);
          if (api.placementGeneration !== undefined &&
              (!isCurrentPlacement(opts, api) || !handlerMatchesPlacement(instance, api))) {
            throw new ServiceInvalidatedError(key);
          }
        } catch (error) {
          if (!(error instanceof ServiceInvalidatedError)) throw error;
          if (resolution >= MAX_SERVICE_RESOLUTIONS) {
            log.warn(`${label} Service ${key} changed during ${resolution} handler builds; asking the client to retry`);
            serviceKeptChanging = true;
            throw errors.SCHEMA_BUILD_UNAVAILABLE();
          }
          const resolved = await resolveAgain('during-build');
          if (!resolved) return;
          api = resolved;
          continue;
        }
        if (forwardWebSocketUpgrade(req, res, instance)) return;
        return instance.handler(req, res, next);
      }
    } catch (error) {
      // As with admission control, a 200 would hide a refusal that clients,
      // proxies and load balancers have to act on: answer 503 with a retry hint.
      if (isRetryableRefusal(error) && !res.headersSent) {
        // The queue turns over within its wait; the database is expected back
        // sooner, as the error handler tells clients for every other route, and
        // a burst of service changes sooner still.
        const retryAfter =
          error.code === 'SERVICE_UNAVAILABLE'
            ? String(DATABASE_RETRY_AFTER_SECONDS)
            : serviceKeptChanging
              ? String(SERVICE_CHANGING_RETRY_AFTER_SECONDS)
              : retryAfterSeconds(buildLimits.queueWaitMs);
        respondWithGraphQLError(res, error, {
          status: 503,
          headers: { 'Retry-After': retryAfter },
          requestId: req.requestId
        });
        return;
      }
      if (error instanceof ConstructiveError && error.code === 'SCHEMA_NAME_CONFLICT' && !res.headersSent) {
        respondWithGraphQLError(res, error, { requestId: req.requestId });
        return;
      }
      const errorId = logInternalError(error, `${label} PostGraphile middleware error`);
      if (!res.headersSent) {
        respondWithGraphQLError(
          res,
          new ConstructiveError({
            code: 'INTERNAL_FAILURE',
            message: format('UNKNOWN_ERROR'),
            errorClass: 'internal',
            http: 500
          }),
          { errorId }
        );
        return;
      }
      next(error);
    }
  };
};
