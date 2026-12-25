jest.mock('pg-cache', () => ({
  ...jest.requireActual('pg-cache'),
  getPgPool: jest.fn()
}));

jest.mock('@constructive-io/express-context', () => ({
  createDefaultRegistry: jest.fn(() => ({
    resolve: jest.fn().mockResolvedValue(undefined)
  }))
}));

import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { getPgPool } from 'pg-cache';

import type { ApiOptions } from '../../types';
import { getApiConfig } from '../api';
import { API_ROLE_VALIDATION_SQL, validateApiRoles } from '../api-roles';
import { activeRoutingPool, ResolvedRoute, resolveRoute, resolveRouteWithShadow, routerDatabasePool, routeToApiStructure, servedDatabasePool } from '../routing';

const mockGetPgPool = getPgPool as jest.MockedFunction<typeof getPgPool>;
const SERVED_DATABASE = 'constructive';

const matchedRoute = (overrides: Partial<ResolvedRoute> = {}): ResolvedRoute => ({
  route_binding_id: 'rb-1',
  hostname: 'api.example.com',
  matched_wildcard: false,
  matched_path: '/',
  method: null,
  priority: 0,
  domain_id: 'dom-1',
  target_catalog_id: 'cat-1',
  target_module: 'apis',
  target_source_id: 'api-src-1',
  target_owner_scope: 'database',
  target_owner_key: 'db-1',
  resolved_config: {
    api_id: 'api-1',
    database_id: 'db-1',
    role_name: 'api_role',
    anon_role: 'api_anon',
    is_public: true,
    schemas: ['app_public']
  },
  verification_status: 'verified',
  tls_status: 'ready',
  tls_secret_name: 'tls-api-example-com',
  ...overrides
});

const noMatchRoute = (): ResolvedRoute =>
  matchedRoute({ route_binding_id: null, target_module: null, resolved_config: null });

const createPool = (query: jest.Mock): Pool => ({ query } as unknown as Pool);

describe('routerDatabasePool', () => {
  afterEach(() => mockGetPgPool.mockReset());

  it.each([undefined, {}])('uses the served pool without router overrides (%p)', (routerPg) => {
    const served = createPool(jest.fn());
    const opts = { pg: { database: SERVED_DATABASE }, routerPg };
    mockGetPgPool.mockReturnValue(served);

    expect(routerDatabasePool(opts)).toBe(servedDatabasePool(opts));
    expect(mockGetPgPool).toHaveBeenCalledWith(opts.pg);
  });

  it('passes a distinct router host even if it uses the served database name', () => {
    const served = createPool(jest.fn());
    const router = createPool(jest.fn());
    mockGetPgPool.mockImplementation(({ host }) => host === 'router' ? router : served);
    const opts = {
      pg: { database: SERVED_DATABASE, host: 'served', pool: { queryTimeoutMillis: 30000, resetSessionOnRelease: true } },
      routerPg: { host: 'router', pool: { max: 2 } }
    };

    expect(servedDatabasePool(opts)).toBe(served);
    expect(routerDatabasePool(opts)).toBe(router);
    expect(mockGetPgPool).toHaveBeenLastCalledWith({
      database: SERVED_DATABASE,
      host: 'router',
      pool: { queryTimeoutMillis: 30000, resetSessionOnRelease: true, max: 2 }
    });
  });
});

describe('shadow routing', () => {
  const host = 'api.example.com';
  const plane = {
    database_id: 'db-platform',
    schema_name: 'routing_public',
    resolver_schema_name: 'routing_public',
    resolver_function_name: 'resolve_route'
  };
  const setup = (
    routerPg: ApiOptions['routerPg'],
    servedRoute = matchedRoute(),
    routerRoute = matchedRoute()
  ) => {
    const createQuery = (route: ResolvedRoute) => jest.fn(async (sql: string) => ({
      rows: sql.includes('routing_planes()') ? [plane] : [route]
    }));
    const servedQuery = createQuery(servedRoute);
    const routerQuery = createQuery(routerRoute);
    const served = createPool(servedQuery);
    const router = createPool(routerQuery);
    mockGetPgPool.mockImplementation(({ database }) => database === 'router' ? router : served);
    const opts = { pg: { database: SERVED_DATABASE }, routerPg };
    return { routerQuery, servedQuery, served, router, lookup: () => resolveRouteWithShadow(opts, activeRoutingPool(opts), host) };
  };
  const drain = () => new Promise<void>((resolve) => setImmediate(resolve));
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    mockGetPgPool.mockReset();
  });

  it.each([undefined, false])('keeps the configured router live with no comparison (%p)', async (shadowRead) => {
    const route = matchedRoute();
    const { servedQuery, routerQuery, lookup } = setup({ database: 'router', shadowRead }, noMatchRoute(), route);
    expect((await lookup())?.route).toBe(route);
    expect(servedQuery).not.toHaveBeenCalled();
    expect(routerQuery).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    { shadowRead: true },
    { shadowRead: true, database: SERVED_DATABASE, pool: { max: 1 } }
  ])('does not look up a shadow pool on the same connection (%p)', async (routerPg) => {
    const { servedQuery, routerQuery, lookup } = setup(routerPg);
    expect(await lookup()).not.toBeNull();
    expect(servedQuery).toHaveBeenCalledTimes(2);
    expect(routerQuery).not.toHaveBeenCalled();
    expect(mockGetPgPool).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the served result and does not warn on equivalent routes', async () => {
    const route = matchedRoute({ resolved_config: { a: 1, b: { x: 2, y: 3 } } });
    const equivalent = matchedRoute({ resolved_config: { b: { y: 3, x: 2 }, a: 1 } });
    const { servedQuery, routerQuery, lookup } = setup({ database: 'router', shadowRead: true }, route, equivalent);
    expect((await lookup())?.route).toBe(route);
    await drain();
    expect(servedQuery).toHaveBeenCalledTimes(2);
    expect(routerQuery).toHaveBeenCalledWith(expect.stringContaining('resolve_route'), [host]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['router misses the host', matchedRoute(), noMatchRoute()],
    ['only router matches the host', noMatchRoute(), matchedRoute()],
    ['different route binding', matchedRoute(), matchedRoute({ route_binding_id: 'rb-2' })],
    ['different resolved config', matchedRoute(), matchedRoute({ resolved_config: { api_id: 'api-2' } })]
  ] as const)('warns without changing the response when %s', async (_label, served, router) => {
    const { lookup } = setup({ database: 'router', shadowRead: true }, served, router);
    const match = await lookup();
    if (served.route_binding_id) expect(match?.route).toBe(served);
    else expect(match).toBeNull();
    await drain();
    expect(warn).toHaveBeenCalledWith('[routing-shadow-read]', {
      host,
      reason: 'mismatch',
      served: served.route_binding_id ? expect.objectContaining({ routeBindingId: served.route_binding_id }) : null,
      router: router.route_binding_id ? expect.objectContaining({ routeBindingId: router.route_binding_id }) : null,
      resolvedConfigDiffers: served.resolved_config !== null && router.resolved_config !== null
        ? router.resolved_config.api_id !== served.resolved_config.api_id
        : true
    });
  });

  it('returns the served result before the router settles and warns when it fails', async () => {
    const route = matchedRoute();
    const { routerQuery, lookup } = setup({ database: 'router', shadowRead: true }, route);
    let rejectRouter: (error: Error) => void;
    routerQuery.mockImplementationOnce(() => new Promise((_, reject) => { rejectRouter = reject; }));

    expect((await lookup())?.route).toBe(route);
    expect(routerQuery).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    rejectRouter(new Error('router unavailable'));
    await drain();
    expect(warn).toHaveBeenCalledWith('[routing-shadow-read]', {
      host,
      reason: 'error',
      served: expect.objectContaining({ routeBindingId: 'rb-1' }),
      error: 'router unavailable'
    });
  });
});

describe('resolveRoute', () => {
  it('returns the row when a route matches', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [matchedRoute()] });
    const row = await resolveRoute(createPool(query), 'constructive_routing_public', 'api.example.com');
    expect(row?.route_binding_id).toBe('rb-1');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(`"constructive_routing_public".resolve_route($1, '/', NULL)`),
      ['api.example.com']
    );
  });

  it('returns null on the contract no-match row (route_binding_id IS NULL)', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [noMatchRoute()] });
    const row = await resolveRoute(createPool(query), 'constructive_routing_public', 'nope.example.com');
    expect(row).toBeNull();
  });

  it('returns null when the resolver function is not installed', async () => {
    const query = jest.fn().mockRejectedValue(Object.assign(new Error('undefined function'), { code: '42883' }));
    const row = await resolveRoute(createPool(query), 'constructive_routing_public', 'api.example.com');
    expect(row).toBeNull();
  });

  it('returns null when the routing schema does not exist', async () => {
    const query = jest.fn().mockRejectedValue(Object.assign(new Error('invalid schema'), { code: '3F000' }));
    const row = await resolveRoute(createPool(query), 'constructive_routing_public', 'api.example.com');
    expect(row).toBeNull();
  });

  it('rethrows unexpected database errors', async () => {
    const query = jest.fn().mockRejectedValue(Object.assign(new Error('boom'), { code: '57P01' }));
    await expect(
      resolveRoute(createPool(query), 'constructive_routing_public', 'api.example.com')
    ).rejects.toThrow('boom');
  });

  it('rejects unsafe schema names without querying', async () => {
    const query = jest.fn();
    const row = await resolveRoute(createPool(query), 'bad"; DROP TABLE x;--', 'api.example.com');
    expect(row).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});

describe('routeToApiStructure', () => {
  const opts = { pg: { database: SERVED_DATABASE }, api: { isPublic: true } } as unknown as ApiOptions;

  it('maps an api-target route onto ApiStructure', () => {
    const servedPool = createPool(jest.fn());
    mockGetPgPool.mockReturnValue(servedPool as never);
    const structure = routeToApiStructure(matchedRoute(), opts);
    expect(structure).toEqual(
      expect.objectContaining({
        apiId: 'api-1',
        databaseId: 'db-1',
        tenantPool: servedPool,
        roleName: 'api_role',
        anonRole: 'api_anon',
        schema: ['app_public'],
        isPublic: true
      })
    );
  });

  it('returns null for non-api targets', () => {
    expect(routeToApiStructure(matchedRoute({ target_module: 'sites' }), opts)).toBeNull();
  });

  it('returns null when resolved_config lacks api essentials', () => {
    expect(routeToApiStructure(matchedRoute({ resolved_config: {} }), opts)).toBeNull();
  });

  it.each([
    ['role_name', null],
    ['role_name', ''],
    ['role_name', '   '],
    ['role_name', undefined],
    ['anon_role', null],
    ['anon_role', ''],
    ['anon_role', '   '],
    ['anon_role', undefined]
  ])('throws MISSING_API_ROLE when %s is %p instead of inventing a role', (column, value) => {
    const route = matchedRoute({
      resolved_config: { ...(matchedRoute().resolved_config as Record<string, unknown>), [column]: value }
    });
    expect(() => routeToApiStructure(route, opts)).toThrow(
      expect.objectContaining({ code: 'MISSING_API_ROLE', column, apiId: 'api-1' })
    );
  });

  it.each(['role_name', 'anon_role'] as const)(
    'throws API_ROLE_FORBIDDEN when %s bypasses RLS',
    async (column) => {
      const route = matchedRoute({
        resolved_config: { ...(matchedRoute().resolved_config as Record<string, unknown>), [column]: 'privileged_role' }
      });
      const query = jest.fn().mockResolvedValue({ rows: [{ rolname: 'privileged_role', reason: 'member of privileged role' }] });
      await expect(validateApiRoles(createPool(query), routeToApiStructure(route, opts)!)).rejects.toMatchObject(
        { code: 'API_ROLE_FORBIDDEN', column, apiId: 'api-1' }
      );
      expect(query).toHaveBeenCalledTimes(1);
      expect(query).toHaveBeenCalledWith(API_ROLE_VALIDATION_SQL, [
        expect.arrayContaining(['privileged_role']), routeToApiStructure(route, opts)!.schema
      ]);
    }
  );
});

describe('getApiConfig with scoped routing enabled', () => {
  const createRequest = (headers: Record<string, string>): Request => {
    const normalized = new Map(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
    );
    return {
      protocol: 'http',
      originalUrl: '/graphql',
      path: '/graphql',
      method: 'POST',
      get: jest.fn((name: string) => normalized.get(name.toLowerCase()))
    } as unknown as Request;
  };

  const createOptions = (): ApiOptions => ({
    pg: { database: SERVED_DATABASE },
    api: {
      isPublic: true,
      metaSchemas: ['metaschema_public']
    }
  } as unknown as ApiOptions);

  beforeEach(() => {
    svcCache.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    svcCache.clear();
  });

  const schemaValidationRows = (params: unknown[]) => ({
    rows: (params[0] as string[]).map((schemaName) => ({ schema_name: schemaName }))
  });

  const ownPlane = {
    database_id: 'db-platform',
    schema_name: 'routing_public',
    resolver_schema_name: 'example_platform_resolver',
    resolver_function_name: 'resolve_route'
  };

  it('resolves via resolve_route (host only) as the sole resolver', async () => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) return { rows: [ownPlane] };
      if (sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'app_public' }] };
      if (sql.includes('resolve_route')) return { rows: [matchedRoute()] };
      throw new Error(`unexpected query: ${sql}`);
    });
    const pool = createPool(query);
    mockGetPgPool.mockReturnValue(pool as never);

    const result = await getApiConfig(createOptions(), createRequest({ host: 'api.example.com' }));

    expect(result).toEqual(expect.objectContaining({ apiId: 'api-1', tenantPool: pool }));
    expect(mockGetPgPool).toHaveBeenCalledWith(expect.objectContaining({ database: SERVED_DATABASE }));
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(`"example_platform_resolver".resolve_route($1, '/', NULL)`),
      ['api.example.com']
    );
  });

  it('returns null (no fallback) when resolve_route has no match', async () => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) return { rows: [ownPlane] };
      if (sql.includes('resolve_route')) return { rows: [noMatchRoute()] };
      throw new Error(`unexpected query (no legacy fallback): ${sql}`);
    });
    mockGetPgPool.mockReturnValue(createPool(query) as never);

    const result = await getApiConfig(createOptions(), createRequest({ host: 'nomatch.example.com' }));

    expect(result).toBeFalsy();
    expect(query.mock.calls.some(([sql]) => String(sql).includes('services_public'))).toBe(false);
  });

  it('throws ROUTING_PLANE_INCOMPLETE when a database plane names no resolver', async () => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('resolve_route')) return { rows: [noMatchRoute()] };
      if (sql.includes('function_resolution.routing_planes()')) {
        return {
          rows: [ownPlane, {
            database_id: 'db-2',
            schema_name: 'tenant-routing-public',
            resolver_schema_name: 'example-tenant-resolver',
            resolver_function_name: null as string | null
          }]
        };
      }
      throw new Error(`unexpected query: ${sql}`);
    });
    mockGetPgPool.mockReturnValue(createPool(query) as never);

    await expect(
      getApiConfig(createOptions(), createRequest({ host: 'nomatch.example.com' }))
    ).rejects.toMatchObject({ code: 'ROUTING_PLANE_INCOMPLETE', databaseId: 'db-2' });
  });

  it('throws ROUTING_PLANE_INCOMPLETE when a plane names no resolver schema', async () => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) {
        return { rows: [{ ...ownPlane, resolver_schema_name: null as string | null }] };
      }
      throw new Error(`unexpected query: ${sql}`);
    });
    mockGetPgPool.mockReturnValue(createPool(query) as never);

    await expect(
      getApiConfig(createOptions(), createRequest({ host: 'api.example.com' }))
    ).rejects.toMatchObject({ code: 'ROUTING_PLANE_INCOMPLETE', databaseId: 'db-platform' });
    expect(query.mock.calls.some(([sql]) => String(sql).includes('resolve_route'))).toBe(false);
  });

  it('resolves a tenant plane host through that plane resolver schema', async () => {
    const tenantPlane = {
      database_id: 'db-1',
      schema_name: 'tenant-routing-public',
      resolver_schema_name: 'example-tenant-resolver',
      resolver_function_name: 'resolve_route'
    };
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) return { rows: [ownPlane, tenantPlane] };
      if (sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'app_public' }] };
      if (sql.includes('"example_platform_resolver".resolve_route')) return { rows: [noMatchRoute()] };
      if (sql.includes('"example-tenant-resolver".resolve_route')) return { rows: [matchedRoute()] };
      throw new Error(`unexpected query: ${sql}`);
    });
    const pool = createPool(query);
    mockGetPgPool.mockReturnValue(pool as never);

    const result = await getApiConfig(createOptions(), createRequest({ host: 'api.example.com' }));

    expect(result).toEqual(expect.objectContaining({ apiId: 'api-1', tenantPool: pool }));
    expect(mockGetPgPool).toHaveBeenCalledWith(expect.objectContaining({ database: SERVED_DATABASE }));
    expect(query.mock.calls.some(([sql]) => String(sql).includes('public".resolve_route'))).toBe(false);
  });

  it.each([
    ['db-1', ['alpha-app-public'], ['alpha-app-public'], true],
    ['db-1', ['alpha-app-public', 'beta-app-public'], ['alpha-app-public'], false],
    ['db-1', ['metaschema_public'], [], false],
    ['db-1', ['alpha_app_private'], ['alpha_app_private'], false],
    ['db-1', ['alpha-app-private'], ['alpha-app-private'], false],
    ['db-platform', ['routing_private'], ['routing_private'], true]
  ])('checks resolved schema ownership for %s and %j', async (databaseId, schemas, catalogSchemas, allowed) => {
    const route = matchedRoute({
      resolved_config: {
        ...matchedRoute().resolved_config,
        database_id: databaseId,
        schemas
      }
    });
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) return { rows: [ownPlane] };
      if (sql.includes('function_resolution.database_export_catalog')) {
        expect(params).toEqual([databaseId, schemas]);
        return { rows: catalogSchemas.map((schema_name) => ({ schema_name })) };
      }
      if (sql.includes('app_scope.platform_database_id()')) {
        expect(params).toEqual([databaseId]);
        return { rows: [{ platform: databaseId === 'db-platform' }] };
      }
      if (sql.includes('resolve_route')) return { rows: [route] };
      throw new Error(`unexpected query: ${sql}`);
    });
    mockGetPgPool.mockReturnValue(createPool(query) as never);

    const req = createRequest({ host: 'api.example.com' });
    const result = getApiConfig(createOptions(), req);
    if (allowed) {
      await expect(result).resolves.toMatchObject({ databaseId, schema: schemas });
      expect(svcCache.has(req.svc_key!)).toBe(true);
    } else {
      await expect(result).rejects.toMatchObject({ code: 'API_SCHEMA_FORBIDDEN' });
      expect(svcCache.has(req.svc_key!)).toBe(false);
    }
  });

  it('throws NO_DATABASE_ID when a route resolves without a database id (no default database)', async () => {
    const routeWithoutDbId = matchedRoute({
      resolved_config: {
        api_id: 'api-1',
        role_name: 'api_role',
        anon_role: 'api_anon',
        is_public: true,
        schemas: ['app_public']
      }
    });
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (sql.includes('information_schema.schemata')) return schemaValidationRows(params);
      if (sql.includes('function_resolution.routing_planes()')) return { rows: [ownPlane] };
      if (sql.includes('resolve_route')) return { rows: [routeWithoutDbId] };
      throw new Error(`unexpected query: ${sql}`);
    });
    mockGetPgPool.mockReturnValue(createPool(query) as never);

    await expect(
      getApiConfig(createOptions(), createRequest({ host: 'api.example.com' }))
    ).rejects.toMatchObject({ code: 'NO_DATABASE_ID' });
  });
});
