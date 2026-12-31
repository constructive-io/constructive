import './types';

import { ConstructiveError, errors } from '@constructive-io/errors';
import {
  createDefaultRegistry,
  LoaderContext,
  LoaderRegistry
} from '@constructive-io/express-context';
import { parseUrl } from '@constructive-io/url-domains';
import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import { NextFunction, Request, Response } from 'express';
import { clearStorageModuleCache } from 'graphile-presigned-url-plugin';
import { Pool } from 'pg';

import errorPage50x from '../errors/50x';
import errorPage404Message from '../errors/404-message';
import { isDatabaseUnavailableError } from '../errors/database-availability';
import { respondWithError } from '../errors/graphql-response';
import { ApiConfigResult, ApiError, ApiOptions, ApiStructure, AuthSettings, DatabaseSettings, PubkeyChallengeSettings, RlsModule, WebauthnSettings } from '../types';
import { validateApiRoles, validateServerLogin } from './api-roles';
import { evictServiceKey, generationOf, SERVICE_CHANGING_RETRY_AFTER_SECONDS } from './cache-generation';
import { invalidateDatabaseEndpoints } from './database-endpoints';
import { isCurrentPlacement, PlacementError, resolvePlacementTarget } from './placement';
import { activeRoutingPool, requireApiRole, resolveRouteWithShadow, routeToApiDetails, routeToApiStructure, servedDatabasePool } from './routing';

const log = new Logger('api');

// =============================================================================
// Module Loader Registry (replaces inline SQL queries for per-db config)
// =============================================================================

const defaultRegistry: LoaderRegistry = createDefaultRegistry();

export const createRequestLoaderRegistry = (opts: ApiOptions): LoaderRegistry =>
  opts.routerPg?.placementRouting === true ? defaultRegistry : createDefaultRegistry();

/**
 * Drop the settings a host is built from (CORS origins, auth, RLS, database,
 * pubkey and WebAuthn settings) for one database, or for all. Each loader
 * keeps its own short-lived cache, so a host evicted by a flush and rebuilt
 * within that time would otherwise take the old settings again, and keep them
 * for as long as the host stays cached.
 */
export const invalidateApiSettings = (databaseId?: string): void => {
  defaultRegistry.invalidate(databaseId);
  invalidateDatabaseEndpoints(databaseId);
};

// =============================================================================
// SQL Queries (API resolution only — module queries now live in loaders)
// =============================================================================

// Private-header X-Api-Name lookup. X-Api-Name is a trusted internal selector
// (only honored when the server runs with isPublic=false): it addresses a
// database's API surface by name. The routing tables sit behind member RLS and
// no request identity exists yet, so the login reads through the login-only
// SECURITY DEFINER reader, which resolves the database's apis plane itself.
// `is_published` governs cross-scope route visibility, not internal
// addressability, so it does not filter this lookup.
const API_BY_NAME_SQL = `
  SELECT api_id, api_database_id AS database_id, role_name, anon_role, is_public, schemas
  FROM function_resolution.api_by_name($1, $2)
  LIMIT 1
`;

// =============================================================================
// Types (API resolution only — module types now in express-context)
// =============================================================================

interface ApiRow {
  api_id: string;
  database_id: string;
  role_name: string;
  anon_role: string;
  is_public: boolean;
  schemas: string[];
}

interface ResolveContext {
  opts: ApiOptions;
  routingPool: Pool;
  domain: string;
  subdomain: string | null;
  cacheKey: string;
  headers: RoutingHeaders;
  host: string;
  getTenant: (databaseId?: string) => Promise<ApiTenant>;
  validateSchemas: (pool: Pool) => Promise<string[]>;
  validatedSchemas?: string[];
}

type ApiTenant = Pick<ApiStructure, 'tenantPool' | 'placementGeneration' | 'placementDatabase'>;

type ResolutionMode = 
  | 'schemata-header'
  | 'api-name-header'
  | 'meta-schema-header'
  | 'scoped-route';

type PrivateHeaderMode = Exclude<ResolutionMode, 'scoped-route'>;

interface RoutingHeaders {
  schemata?: string;
  apiName?: string;
  metaSchema?: string;
  databaseId?: string;
}

// =============================================================================
// Module Resolution (via loader registry)
// =============================================================================

interface ResolvedModuleSettings {
  rlsModule?: RlsModule;
  realtimeModule?: { schemaName: string };
  authSettings?: AuthSettings;
  corsOrigins?: string[];
  databaseSettings?: DatabaseSettings;
  pubkeyChallengeSettings?: PubkeyChallengeSettings;
  webauthnSettings?: WebauthnSettings;
}

/**
 * Build a LoaderContext from the API row and options.
 * This is used to resolve per-database module settings via the loader registry.
 */
const buildLoaderContext = (
  routingPool: Pool,
  tenantPool: Pool,
  row: ApiRow
): LoaderContext => ({
  routingPool,
  tenantPool,
  databaseId: row.database_id,
  apiId: row.api_id
});

/**
 * Resolve all per-database module settings in parallel via the loader registry.
 * Each loader independently caches by databaseId — repeated calls are cheap.
 */
const resolveModuleSettings = async (
  registry: LoaderRegistry,
  ctx: LoaderContext
): Promise<ResolvedModuleSettings> => {
  const [
    rlsModule,
    authSettings,
    corsOrigins,
    databaseSettings,
    pubkeyChallengeSettings,
    webauthnSettings
  ] = await Promise.all([
    registry.resolve<RlsModule>('rlsModule', ctx),
    registry.resolve<AuthSettings>('authSettings', ctx),
    registry.resolve<string[]>('corsOrigins', ctx),
    registry.resolve<DatabaseSettings>('databaseSettings', ctx),
    registry.resolve<PubkeyChallengeSettings>('pubkeyChallengeSettings', ctx),
    registry.resolve<WebauthnSettings>('webauthnSettings', ctx)
  ]);

  return {
    rlsModule,
    realtimeModule: databaseSettings?.enableRealtime
      ? await registry.resolve<{ schemaName: string }>('realtimeModule', ctx)
      : undefined,
    authSettings,
    corsOrigins,
    databaseSettings,
    pubkeyChallengeSettings,
    webauthnSettings
  };
};

// =============================================================================
// Helpers
// =============================================================================

export const isApiError = (result: ApiConfigResult): result is ApiError =>
  !!result && typeof (result as ApiError).errorHtml === 'string';

/**
 * Every resolved API surface must carry a database id — there is no default
 * database. A resolved structure without one is a misconfiguration; fail loud
 * rather than silently proceeding with an undefined tenant.
 */
const assertDatabaseId = (result: ApiStructure): void => {
  if (!result.databaseId) {
    const error = new Error(
      'No database id resolved for this request. A database id is required; there is no default database.'
    ) as Error & { code?: string };
    error.code = 'NO_DATABASE_ID';
    throw error;
  }
};

const parseCommaSeparatedHeader = (value: string): string[] =>
  value.split(',').map((s) => s.trim()).filter(Boolean);

const getPrivateHeaderMode = (headers: RoutingHeaders): PrivateHeaderMode | null => {
  if (headers.apiName) return 'api-name-header';
  if (headers.schemata) return 'schemata-header';
  if (headers.metaSchema) return 'meta-schema-header';
  return null;
};

const getRoutingHeaders = (req: Request): RoutingHeaders => ({
  schemata: req.get('X-Schemata'),
  apiName: req.get('X-Api-Name'),
  metaSchema: req.get('X-Meta-Schema'),
  databaseId: req.get('X-Database-Id')
});

const getUrlDomains = (req: Request): { domain: string; subdomains: string[] } => {
  const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
  const parsed = parseUrl(fullUrl);
  return {
    domain: parsed.domain ?? '',
    subdomains: parsed.subdomains ?? []
  };
};

export const getSubdomain = (subdomains: string[]): string | null => {
  const filtered = subdomains.filter((name) => name !== 'www');
  return filtered.length ? filtered.join('.') : null;
};

export const getSvcKey = (opts: ApiOptions, req: Request): string => {
  const { domain, subdomains } = getUrlDomains(req);
  const baseKey = subdomains.filter((n) => n !== 'www').concat(domain).join('.');

  if (opts.api?.isPublic === false) {
    const headers = getRoutingHeaders(req);
    const mode = getPrivateHeaderMode(headers);
    if (mode === 'api-name-header') {
      return `api:${headers.databaseId}:${headers.apiName}`;
    }
    if (mode === 'schemata-header') {
      return `schemata:${headers.databaseId}:${headers.schemata}`;
    }
    if (mode === 'meta-schema-header') {
      return `metaschema:api:${headers.databaseId}`;
    }
  }
  return baseKey;
};

const toApiStructure = (row: ApiRow, tenant: ApiTenant, settings: ResolvedModuleSettings = {}): ApiStructure => ({
  apiId: row.api_id,
  ...tenant,
  anonRole: requireApiRole('anon_role', row.anon_role, row.api_id),
  roleName: requireApiRole('role_name', row.role_name, row.api_id),
  schema: row.schemas || [],
  rlsModule: settings.rlsModule,
  realtimeModule: settings.realtimeModule,
  domains: [],
  databaseId: row.database_id,
  isPublic: row.is_public,
  authSettings: settings.authSettings,
  corsOrigins: settings.corsOrigins,
  databaseSettings: settings.databaseSettings,
  pubkeyChallengeSettings: settings.pubkeyChallengeSettings,
  webauthnSettings: settings.webauthnSettings
});

const createAdminStructure = (
  opts: ApiOptions,
  tenant: ApiTenant,
  schemas: string[],
  databaseId?: string
): ApiStructure => ({
  ...tenant,
  anonRole: requireApiRole('anon_role', opts.api?.anonRole, undefined),
  roleName: requireApiRole('role_name', opts.api?.roleName, undefined),
  schema: schemas,
  domains: [],
  databaseId,
  isPublic: false
});

// =============================================================================
// Database Queries (API resolution only)
// =============================================================================

const validateSchemata = async (pool: Pool, schemas: string[], label: string, source: string[]): Promise<string[]> => {
  const result = await pool.query(
    `SELECT schema_name FROM information_schema.schemata WHERE schema_name = ANY($1::text[])`,
    [schemas]
  );
  const validatedSchemas = result.rows.map((row: { schema_name: string }) => row.schema_name);
  if (validatedSchemas.length === 0) {
    const error = new Error(`No valid schemas found. Configured ${label}: [${source.join(', ')}]`) as Error & { code?: string };
    error.code = 'NO_VALID_SCHEMAS';
    throw error;
  }
  return validatedSchemas;
};

const queryByApiName = async (
  pool: Pool,
  databaseId: string,
  name: string
): Promise<ApiRow | null> => {
  const result = await pool.query<ApiRow>(API_BY_NAME_SQL, [databaseId, name]);
  return result.rows[0] ?? null;
};

const validateApiSchemaOwnership = async (pool: Pool, api: ApiStructure): Promise<void> => {
  if (!api.schema.length) return;

  // Use the database's catalog, not schema names supplied by the route.
  const { rows } = await pool.query<{ schema_name: string }>(
    `SELECT schema_name FROM function_resolution.database_export_catalog($1)
     WHERE schema_name = ANY($2::text[])`,
    [api.databaseId, api.schema]
  );
  const ownedSchemas = new Set(rows.map(({ schema_name }) => schema_name));
  const forbidden = () => Object.assign(
    new Error(`API ${api.apiId} resolves to schemas not allowed for database ${api.databaseId}`), {
      code: 'API_SCHEMA_FORBIDDEN'
    }
  );
  if (api.schema.some((schema) => !ownedSchemas.has(schema))) throw forbidden();

  if (api.schema.some((schema) => /[-_]private$/.test(schema))) {
    const platform = await pool.query<{ platform: boolean }>(
      'SELECT app_scope.platform_database_id() = $1::uuid AS platform',
      [api.databaseId]
    );
    if (platform.rows[0]?.platform !== true) throw forbidden();
  }
};

// =============================================================================
// Resolution Logic
// =============================================================================

const determineMode = (ctx: ResolveContext): ResolutionMode => {
  const { opts, headers } = ctx;

  if (opts.api?.isPublic === false) {
    return getPrivateHeaderMode(headers) ?? 'scoped-route';
  }
  return 'scoped-route';
};

const resolveSchemataHeader = async (
  ctx: ResolveContext
): Promise<ApiConfigResult> => {
  const { opts, headers } = ctx;
  const tenant = await ctx.getTenant(headers.databaseId);
  const validatedSchemas = ctx.validatedSchemas ?? await ctx.validateSchemas(tenant.tenantPool);
  const headerSchemas = parseCommaSeparatedHeader(headers.schemata!);
  const validSet = new Set(validatedSchemas);
  const validHeaderSchemas = headerSchemas.filter((s) => validSet.has(s));

  if (validHeaderSchemas.length === 0) {
    return { errorHtml: 'No valid schemas found for the supplied X-Schemata header.' };
  }

  return createAdminStructure(opts, tenant, validHeaderSchemas, headers.databaseId);
};

const resolveApiNameHeader = async (ctx: ResolveContext): Promise<ApiStructure | null> => {
  const { opts, routingPool, headers } = ctx;
  if (!headers.databaseId) return null;

  const row = await queryByApiName(routingPool, headers.databaseId, headers.apiName!);
  
  if (!row) {
    log.debug(`[api-name-lookup] No API found for databaseId=${headers.databaseId} name=${headers.apiName}`);
    return null;
  }

  const tenant = await ctx.getTenant(row.database_id);
  if (!ctx.validatedSchemas) await ctx.validateSchemas(tenant.tenantPool);
  if (tenant.placementGeneration !== undefined && !isCurrentPlacement(opts, { ...tenant, databaseId: row.database_id })) {
    throw errors.SCHEMA_BUILD_UNAVAILABLE();
  }
  const loaderCtx = buildLoaderContext(routingPool, tenant.tenantPool, row);
  const settings = await resolveModuleSettings(defaultRegistry, loaderCtx);
  log.debug(`[api-name-lookup] resolved schemas: [${row.schemas?.join(', ')}], rlsModule: ${settings.rlsModule ? 'found' : 'none'}, authSettings: ${settings.authSettings ? 'found' : 'none'}`);
  return toApiStructure(row, tenant, settings);
};

const resolveMetaSchemaHeader = async (ctx: ResolveContext): Promise<ApiStructure> => {
  const tenant = await ctx.getTenant(ctx.headers.databaseId);
  const validatedSchemas = ctx.validatedSchemas ?? await ctx.validateSchemas(tenant.tenantPool);
  return createAdminStructure(ctx.opts, tenant, validatedSchemas, ctx.headers.databaseId);
};

/**
 * Scoped routing plane resolution (host-only): one indexed resolve_route()
 * call against the compiled hostname/route bindings. Path/method routing
 * belongs to Traefik/Ingress — the server only maps host → tenant/api/db/role.
 * This is the sole host resolver. Returns null (→ 404) when disabled,
 * unmatched, the resolver is not installed, or the target is not an api
 * surface. There is no fallback.
 */
const resolveScopedRoute = async (ctx: ResolveContext): Promise<ApiStructure | null> => {
  const { opts, routingPool, host } = ctx;

  const match = await resolveRouteWithShadow(opts, routingPool, host);
  if (!match) return null;

  const placementRouting = opts.routerPg?.placementRouting === true;
  const details = placementRouting ? routeToApiDetails(match.route, opts) : routeToApiStructure(match.route, opts);
  if (!details) return null;

  if (match.planeDatabaseId && details.databaseId !== match.planeDatabaseId) {
    const error = new Error(
      `host ${host} is owned by database ${match.planeDatabaseId}'s routing plane but routes to database ${details.databaseId ?? '<none>'}`
    ) as Error & { code?: string };
    error.code = 'CROSS_DATABASE_ROUTE';
    throw error;
  }

  const structure: ApiStructure = placementRouting
    ? { ...details, ...await ctx.getTenant(details.databaseId) }
    : details as ApiStructure;
  if (placementRouting) {
    await ctx.validateSchemas(structure.tenantPool);
    if (!isCurrentPlacement(opts, structure)) throw errors.SCHEMA_BUILD_UNAVAILABLE();
  }

  log.debug(`[scoped-routing] resolved host=${host} → api=${structure.apiId} databaseId=${structure.databaseId}`);

  if (!structure.databaseId || !structure.apiId) return structure;

  const loaderCtx = buildLoaderContext(routingPool, structure.tenantPool, {
    api_id: structure.apiId,
    database_id: structure.databaseId,
    role_name: structure.roleName,
    anon_role: structure.anonRole,
    is_public: structure.isPublic ?? false,
    schemas: structure.schema
  });
  const settings = await resolveModuleSettings(defaultRegistry, loaderCtx);
  return {
    ...structure,
    rlsModule: settings.rlsModule,
    realtimeModule: settings.realtimeModule,
    authSettings: settings.authSettings,
    corsOrigins: settings.corsOrigins,
    databaseSettings: settings.databaseSettings,
    pubkeyChallengeSettings: settings.pubkeyChallengeSettings,
    webauthnSettings: settings.webauthnSettings
  };
};

// =============================================================================
// Main Resolution Function
// =============================================================================

const resolveApiConfig = async (
  opts: ApiOptions,
  req: Request,
  retries: number
): Promise<ApiConfigResult> => {
  const { domain, subdomains } = getUrlDomains(req);
  const subdomain = getSubdomain(subdomains);
  const cacheKey = getSvcKey(opts, req);

  req.svc_key = cacheKey;
  const startedUnder = generationOf(cacheKey);
  req.apiGeneration = startedUnder;
  const placementRouting = opts.routerPg?.placementRouting === true;
  const getTenant: ResolveContext['getTenant'] = async (databaseId) => {
    if (!placementRouting) return { tenantPool: servedDatabasePool(opts) };
    if (!databaseId) throw new PlacementError('PLACEMENT_NOT_FOUND');
    const { placementGeneration, placementDatabase, tenantPool } = await resolvePlacementTarget(opts, databaseId, (id) => {
      invalidateApiSettings(id);
      clearStorageModuleCache(id);
    });
    return { placementGeneration, placementDatabase, tenantPool };
  };

  // Check cache first
  const cached = svcCache.get(cacheKey) as ApiStructure | undefined;
  if (cached) {
    log.debug(`Cache HIT for key=${cacheKey}`);
    if (!placementRouting && cached.placementGeneration === undefined) return cached;
    if (placementRouting && cached.placementGeneration !== undefined) {
      const target = await getTenant(cached.databaseId);
      if (generationOf(cacheKey) === startedUnder &&
          target.placementGeneration === cached.placementGeneration && target.tenantPool === cached.tenantPool &&
          isCurrentPlacement(opts, cached)) {
        return cached;
      }
    }
    if (generationOf(cacheKey) === startedUnder) evictServiceKey(cacheKey);
    if (retries === 0) throw errors.SCHEMA_BUILD_UNAVAILABLE();
    return resolveApiConfig(opts, req, retries - 1);
  }

  log.debug(`Cache MISS for key=${cacheKey}, resolving API`);

  const tenantPool = placementRouting ? undefined : servedDatabasePool(opts);
  const routingPool = activeRoutingPool(opts);
  const headers = getRoutingHeaders(req);
  const apiOpts = opts.api || {};
  const headerSchemas = headers.schemata ? parseCommaSeparatedHeader(headers.schemata) : [];
  const candidateSchemas =
    apiOpts.isPublic === false && headerSchemas.length
      ? [...new Set([...(apiOpts.metaSchemas || []), ...headerSchemas])]
      : apiOpts.metaSchemas || [];
  const source = headerSchemas.length ? headerSchemas : apiOpts.metaSchemas || [];
  const label = headerSchemas.length ? 'X-Schemata' : 'metaSchemas';
  const validateSchemas = (pool: Pool) => validateSchemata(pool, candidateSchemas, label, source);
  const ctx: ResolveContext = {
    opts,
    routingPool,
    domain,
    subdomain,
    cacheKey,
    headers,
    host: req.get('host') || '',
    getTenant,
    validateSchemas,
    validatedSchemas: tenantPool ? await validateSchemas(tenantPool) : undefined
  };

  // Route to appropriate resolver based on mode
  if (routingPool !== tenantPool) await validateServerLogin(routingPool);
  const mode = determineMode(ctx);
  let result: ApiConfigResult;

  switch (mode) {
  case 'schemata-header':
    result = await resolveSchemataHeader(ctx);
    break;

  case 'api-name-header':
    result = await resolveApiNameHeader(ctx);
    break;

  case 'meta-schema-header':
    result = await resolveMetaSchemaHeader(ctx);
    break;

  case 'scoped-route':
    result = await resolveScopedRoute(ctx);
    break;
  }

  // A lookup can straddle a flush too. Do not repopulate the routing cache
  // (or hand a request a route) read before that invalidation.
  const routeChanged = (): boolean =>
    generationOf(cacheKey) !== startedUnder ||
    (placementRouting && !!result && !isApiError(result) && !isCurrentPlacement(opts, result));
  if (routeChanged()) {
    if (retries === 0) throw errors.SCHEMA_BUILD_UNAVAILABLE();
    return resolveApiConfig(opts, req, retries - 1);
  }

  // Cache successful results
  if (result && !isApiError(result)) {
    assertDatabaseId(result);
    try {
      await validateServerLogin(result.tenantPool);
      if (mode === 'scoped-route' || mode === 'api-name-header') {
        await validateApiSchemaOwnership(routingPool, result);
      }
      await validateApiRoles(result.tenantPool, result);
    } catch (error) {
      if (!routeChanged()) throw error;
    }
    if (routeChanged()) {
      if (retries === 0) throw errors.SCHEMA_BUILD_UNAVAILABLE();
      return resolveApiConfig(opts, req, retries - 1);
    }
    svcCache.set(cacheKey, result);
  }

  return result;
};

export const getApiConfig = (opts: ApiOptions, req: Request): Promise<ApiConfigResult> =>
  resolveApiConfig(opts, req, 2);

// =============================================================================
// Express Middleware
// =============================================================================

export const createApiMiddleware = (opts: ApiOptions) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    log.debug(`[api-middleware] ${req.method} ${req.path}`);

    try {
      const apiConfig = await getApiConfig(opts, req);

      if (isApiError(apiConfig)) {
        res.status(404).send(errorPage404Message('API not found', apiConfig.errorHtml));
        return;
      }

      if (!apiConfig) {
        res.status(404).send(errorPage404Message('API service not found for the given domain/subdomain.'));
        return;
      }

      req.api = apiConfig;
      req.databaseId = apiConfig.databaseId;
      log.debug(`Resolved API: databaseId=${apiConfig.databaseId}, schemas=[${apiConfig.schema?.join(', ')}]`);
      next();
    } catch (error: unknown) {
      if (error instanceof PlacementError) {
        if (!res.headersSent) respondWithError(req, res, error, { status: error.http, requestId: req.requestId });
        return;
      }

      // The database could not be reached: the error handler answers that as
      // a retryable 503, the same way for every route.
      if (isDatabaseUnavailableError(error)) {
        next(error);
        return;
      }

      // The service kept changing while its route was resolved: answer a
      // retryable 503 with Retry-After, never a 500 HTML page.
      if (error instanceof ConstructiveError && error.code === 'SCHEMA_BUILD_UNAVAILABLE') {
        log.warn(
          `[api-middleware] Service ${req.svc_key ?? '<unknown>'} kept changing during resolution; asking the client to retry`
        );
        if (!res.headersSent) {
          respondWithError(req, res, error, {
            status: 503,
            headers: { 'Retry-After': String(SERVICE_CHANGING_RETRY_AFTER_SECONDS) },
            requestId: req.requestId
          });
        }
        return;
      }

      const err = error as Error & { code?: string };

      if (err.code === 'NO_VALID_SCHEMAS') {
        res.status(404).send(errorPage404Message(err.message));
        return;
      }

      if (err.code === 'MISSING_API_ROLE') {
        log.error('[api-middleware] resolved API row has no served role:', err.message);
        res.status(500).send(errorPage50x);
        return;
      }

      if (err.code === 'API_SCHEMA_FORBIDDEN' || err.code === 'API_ROLE_FORBIDDEN' || err.code === 'SERVER_LOGIN_FORBIDDEN') {
        log.error(`[api-middleware] ${err.code}:`, err.message);
        res.status(500).send(errorPage50x);
        return;
      }

      if (err.code === 'NO_DATABASE_ID') {
        log.error('[api-middleware] no database id resolved:', err.message);
        res.status(500).send(errorPage50x);
        return;
      }

      if (err.message?.includes('does not exist')) {
        res.status(404).send(errorPage404Message("The resource you're looking for does not exist."));
        return;
      }

      log.error('API middleware error:', err);
      res.status(500).send(errorPage50x);
    }
  };
};
