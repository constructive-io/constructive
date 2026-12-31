jest.mock('pg-cache', () => ({
  ...jest.requireActual('pg-cache'),
  getPgPool: jest.fn()
}));

jest.mock('@constructive-io/express-context', () => ({
  createDefaultRegistry: jest.fn(() => ({
    resolve: jest.fn().mockResolvedValue(undefined)
  }))
}));

import { ConstructiveError } from '@constructive-io/errors';
import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import type { Request, Response } from 'express';
import type { Pool } from 'pg';
import { getPgPool } from 'pg-cache';

import type { ApiOptions } from '../../types';
import { createApiMiddleware, getApiConfig, getSvcKey } from '../api';
import { API_ROLE_VALIDATION_SQL, SERVER_LOGIN_VALIDATION_SQL } from '../api-roles';
import { clearGenerations, evictAllServiceKeys, evictServiceKey } from '../cache-generation';

const mockGetPgPool = getPgPool as jest.MockedFunction<typeof getPgPool>;
const SERVED_DATABASE = 'constructive';

const createRequest = (headers: Record<string, string>): Request => {
  const normalized = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );

  return {
    protocol: 'http',
    path: '/graphql',
    originalUrl: '/graphql',
    requestId: 'request-id',
    get: jest.fn((name: string) => normalized.get(name.toLowerCase()))
  } as unknown as Request;
};

const createPrivateOptions = (): ApiOptions => ({
  pg: {
    database: SERVED_DATABASE
  },
  api: {
    isPublic: false,
    anonRole: 'custom_anon',
    roleName: 'custom_member',
    metaSchemas: ['metaschema_public']
  }
} as unknown as ApiOptions);

describe('api middleware routing priority', () => {
  beforeEach(() => {
    svcCache.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    svcCache.clear();
  });

  it('uses X-Api-Name before X-Schemata when building private service keys', () => {
    const req = createRequest({
      host: 'admin.localhost',
      'X-Database-Id': 'db-123',
      'X-Api-Name': 'customer-api',
      'X-Schemata': 'app_public'
    });

    expect(getSvcKey(createPrivateOptions(), req)).toBe('api:db-123:customer-api');
  });

  it('uses the same X-Api-Name priority when resolving and caching API config', async () => {
    const query = jest.fn(async (_sql: string, params: unknown[]) => {
      if (_sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (_sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'api_public' }] };
      if (Array.isArray(params[0])) {
        return {
          rows: (params[0] as string[]).map((schemaName) => ({
            schema_name: schemaName
          }))
        };
      }

      if (params[0] === 'db-123' && params[1] === 'customer-api') {
        return {
          rows: [{
            api_id: 'api-123',
            database_id: 'db-123',
            role_name: 'api_role',
            anon_role: 'api_anon',
            is_public: false,
            schemas: ['api_public']
          }]
        };
      }

      return { rows: [] };
    });

    const pool = { query } as unknown as Pool;
    mockGetPgPool.mockReturnValue(pool);

    const req = createRequest({
      host: 'admin.localhost',
      'X-Database-Id': 'db-123',
      'X-Api-Name': 'customer-api',
      'X-Schemata': 'app_public'
    });

    const result = await getApiConfig(createPrivateOptions(), req);

    expect(req.svc_key).toBe('api:db-123:customer-api');
    expect(result).toMatchObject({
      apiId: 'api-123',
      tenantPool: pool,
      anonRole: 'api_anon',
      roleName: 'api_role',
      schema: ['api_public'],
      databaseId: 'db-123',
      isPublic: false
    });
    expect(mockGetPgPool).toHaveBeenCalledWith(expect.objectContaining({ database: SERVED_DATABASE }));
    expect(svcCache.get('api:db-123:customer-api')).toBe(result);
    const calls = query.mock.calls.length;
    await getApiConfig(createPrivateOptions(), req);
    expect(query).toHaveBeenCalledTimes(calls);
    expect(query.mock.calls.filter(([sql]) => sql === API_ROLE_VALIDATION_SQL)).toHaveLength(1);
    expect(query.mock.calls.filter(([sql]) => sql === SERVER_LOGIN_VALIDATION_SQL)).toHaveLength(1);
    expect(query.mock.calls).toEqual(expect.arrayContaining([
      [expect.stringContaining('FROM function_resolution.api_by_name($1, $2)'), ['db-123', 'customer-api']]
    ]));
  });
});

describe('missing served role on an X-Api-Name row', () => {
  beforeEach(() => {
    svcCache.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    svcCache.clear();
  });

  const poolWithApiRow = (row: Record<string, unknown>, forbidden: string[] = []): void => {
    const query = jest.fn(async (_sql: string, params: unknown[]) => {
      if (_sql === SERVER_LOGIN_VALIDATION_SQL) return { rows: [] };
      if (_sql.includes('pg_catalog.pg_roles')) return { rows: forbidden.map((rolname) => ({ rolname, reason: 'superuser or BYPASSRLS' })) };
      if (_sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'api_public' }] };
      if (Array.isArray(params[0])) {
        return { rows: (params[0] as string[]).map((schema_name) => ({ schema_name })) };
      }
      if (params[0] === 'db-123' && params[1] === 'customer-api') {
        return {
          rows: [{
            api_id: 'api-123',
            database_id: 'db-123',
            role_name: 'authenticated',
            anon_role: 'anonymous',
            is_public: false,
            schemas: ['api_public'],
            ...row
          }]
        };
      }
      return { rows: [] };
    });
    mockGetPgPool.mockReturnValue({ query } as unknown as Pool);
  };

  const request = () => createRequest({
    host: 'admin.localhost',
    'X-Database-Id': 'db-123',
    'X-Api-Name': 'customer-api'
  });

  it.each(['role_name', 'anon_role'])('rejects a privileged %s without caching', async (column) => {
    poolWithApiRow({ [column]: 'custom_privileged' }, ['custom_privileged']);
    await expect(getApiConfig(createPrivateOptions(), request())).rejects.toMatchObject({
      code: 'API_ROLE_FORBIDDEN', column
    });
    expect(svcCache.size).toBe(0);
  });

  it('uses configured roles for schema-header APIs', async () => {
    poolWithApiRow({});
    const result = await getApiConfig(createPrivateOptions(), createRequest({
      host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Schemata': 'app_public'
    }));
    expect(result).toMatchObject({ anonRole: 'custom_anon', roleName: 'custom_member' });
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
  ])('throws MISSING_API_ROLE when %s is %p instead of inventing a role, and caches nothing', async (column, value) => {
    poolWithApiRow({ [column]: value });

    await expect(getApiConfig(createPrivateOptions(), request())).rejects.toMatchObject({
      code: 'MISSING_API_ROLE',
      column,
      apiId: 'api-123',
      message: expect.stringContaining(column)
    });
    expect(svcCache.has('api:db-123:customer-api')).toBe(false);
  });

  it('passes the row roles through verbatim when both are present', async () => {
    poolWithApiRow({ role_name: 'authenticated', anon_role: 'anonymous' });

    const result = await getApiConfig(createPrivateOptions(), request());

    expect(result).toMatchObject({ roleName: 'authenticated', anonRole: 'anonymous' });
    expect(svcCache.get('api:db-123:customer-api')).toBe(result);
  });

  it('refuses an API by name if any schema belongs to another database', async () => {
    poolWithApiRow({ schemas: ['api_public', 'other_tenant_public'] });
    const req = request();
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    const next = jest.fn();

    await createApiMiddleware(createPrivateOptions())(req, res as unknown as Response, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(req.api).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
    expect(svcCache.size).toBe(0);
  });
});


describe('API resolution across listener recovery', () => {
  afterEach(() => { svcCache.clear(); jest.clearAllMocks(); });

  it('does not publish a route read before recovery into the cleared cache', async () => {
    let finishLookup!: (value: { rows: object[] }) => void;
    const pendingLookup = new Promise<{ rows: object[] }>(resolve => { finishLookup = resolve; });
    const row = {
      api_id: 'api-123', database_id: 'db-123', role_name: 'authenticated',
      anon_role: 'anonymous', is_public: false, schemas: ['old_schema']
    };
    let reads = 0;
    const query = jest.fn(async (_sql: string, params: unknown[]) => {
      if (_sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (_sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'new_schema' }] };
      if (Array.isArray(params[0])) return { rows: [{ schema_name: 'metaschema_public' }] };
      return ++reads === 1 ? pendingLookup : { rows: [{ ...row, schemas: ['new_schema'] }] };
    });
    mockGetPgPool.mockReturnValue({ query } as unknown as Pool);
    const req = createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' });
    const pending = getApiConfig(createPrivateOptions(), req);
    await Promise.resolve();
    await Promise.resolve();
    expect(reads).toBe(1);
    evictAllServiceKeys();
    finishLookup({ rows: [row] });
    expect(await pending).toMatchObject({ schema: ['new_schema'] });
    expect(svcCache.get(req.svc_key!)).toMatchObject({ schema: ['new_schema'] });
  });

  it.each([false, true])(
    'retries when recovery happens during role validation (old role forbidden: %s)',
    async (oldRoleForbidden) => {
      let startValidation!: () => void;
      const validationStarted = new Promise<void>(resolve => { startValidation = resolve; });
      let finishValidation!: (value: { rows: { rolname: string; reason: string }[] }) => void;
      const firstValidation = new Promise<{ rows: { rolname: string; reason: string }[] }>(resolve => { finishValidation = resolve; });
      let reads = 0;
      let validations = 0;
      const query = jest.fn(async (sql: string) => {
        if (sql === SERVER_LOGIN_VALIDATION_SQL) return { rows: [] };
        if (sql.includes('pg_catalog.pg_roles')) {
          if (++validations !== 1) return { rows: [] };
          startValidation();
          return firstValidation;
        }
        if (sql.includes('information_schema.schemata')) return { rows: [{ schema_name: 'metaschema_public' }] };
        if (sql.includes('function_resolution.database_export_catalog')) {
          return { rows: [{ schema_name: 'old_schema' }, { schema_name: 'new_schema' }] };
        }
        const version = ++reads === 1 ? 'old' : 'new';
        return { rows: [{
          api_id: 'api-123', database_id: 'db-123', role_name: `${version}_role`,
          anon_role: 'anonymous', is_public: false, schemas: [`${version}_schema`]
        }] };
      });
      mockGetPgPool.mockReturnValue({ query } as unknown as Pool);
      const req = createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' });
      const pending = getApiConfig(createPrivateOptions(), req);

      await validationStarted;
      evictAllServiceKeys();
      finishValidation({ rows: oldRoleForbidden ? [{ rolname: 'old_role', reason: 'superuser or BYPASSRLS' }] : [] });

      expect(await pending).toMatchObject({ roleName: 'new_role', schema: ['new_schema'] });
      expect(svcCache.get(req.svc_key!)).toMatchObject({ roleName: 'new_role', schema: ['new_schema'] });
      expect(validations).toBe(2);
    }
  );

  const mockRes = () => {
    const set = jest.fn();
    const json = jest.fn();
    const send = jest.fn();
    const status = jest.fn(() => ({ json, send }));
    const res = { headersSent: false, set, status } as unknown as Response;
    return { res, set, status, json, send };
  };

  const mockFlushingQuery = (stage: 'lookup' | 'validation') => {
    let reads = 0;
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql === SERVER_LOGIN_VALIDATION_SQL) return { rows: [] };
      if (sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'api_public' }] };
      if (sql.includes('pg_catalog.pg_roles')) {
        if (stage === 'validation') evictServiceKey('api:db-123:customer-api');
        return { rows: [] };
      }
      if (Array.isArray(params[0])) return { rows: [{ schema_name: 'metaschema_public' }] };
      reads += 1;
      if (stage === 'lookup') evictServiceKey('api:db-123:customer-api');
      return {
        rows: [{
          api_id: 'api-123',
          database_id: 'db-123',
          role_name: 'authenticated',
          anon_role: 'anonymous',
          is_public: false,
          schemas: ['api_public']
        }]
      };
    });
    mockGetPgPool.mockReturnValue({ query } as unknown as Pool);
    return () => reads;
  };

  it('answers a retryable GraphQL 503 with Retry-After when API config keeps changing during resolution', async () => {
    clearGenerations();
    const getReads = mockFlushingQuery('lookup');
    const { res, set, status, json, send } = mockRes();
    const next = jest.fn();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const logWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    try {
      await createApiMiddleware(createPrivateOptions())(
        createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' }),
        res,
        next
      );

      expect(getReads()).toBe(3);
      expect(next).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(503);
      expect(set).toHaveBeenCalledWith({ 'Retry-After': '2' });
      const [payload] = json.mock.calls[0];
      expect(payload.errors).toHaveLength(1);
      expect(payload.errors[0].extensions).toEqual(
        expect.objectContaining({ code: 'SCHEMA_BUILD_UNAVAILABLE', http: 503, requestId: 'request-id' })
      );
      expect(payload.errors[0].extensions.errorId).toBeUndefined();
      expect(JSON.stringify(payload)).not.toContain('api:db-123:customer-api');
      expect(logError).not.toHaveBeenCalled();
      expect(logWarn).toHaveBeenCalledTimes(1);
      expect(svcCache.size).toBe(0);
    } finally {
      logError.mockRestore();
      logWarn.mockRestore();
    }
  });

  it('answers a retryable REST JSON 503 with Retry-After on non-GraphQL paths when API config keeps changing', async () => {
    clearGenerations();
    mockFlushingQuery('lookup');
    const req = createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' });
    (req as { path: string }).path = '/v1/threads';
    const { res, set, status, json, send } = mockRes();
    const next = jest.fn();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const logWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    try {
      await createApiMiddleware(createPrivateOptions())(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(503);
      expect(set).toHaveBeenCalledWith({ 'Retry-After': '2' });
      expect(json).toHaveBeenCalledWith({
        error: expect.objectContaining({
          code: 'SCHEMA_BUILD_UNAVAILABLE',
          requestId: 'request-id'
        })
      });
      expect(logError).not.toHaveBeenCalled();
    } finally {
      logError.mockRestore();
      logWarn.mockRestore();
    }
  });

  it('rejects getApiConfig with SCHEMA_BUILD_UNAVAILABLE when role validation keeps straddling flushes', async () => {
    clearGenerations();
    mockFlushingQuery('validation');
    const req = createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' });

    const rejected = await getApiConfig(createPrivateOptions(), req).catch((e: unknown) => e);
    expect(rejected).toBeInstanceOf(ConstructiveError);
    expect(rejected).toMatchObject({ code: 'SCHEMA_BUILD_UNAVAILABLE', http: 503 });
    expect(svcCache.size).toBe(0);
  });
});

describe('api middleware when the database cannot be reached', () => {
  beforeEach(() => {
    svcCache.clear();
    jest.clearAllMocks();
  });

  it('hands the error to the error handler instead of answering 500 itself', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
    mockGetPgPool.mockReturnValue({ query: jest.fn().mockRejectedValue(refused) } as unknown as Pool);
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    const next = jest.fn();

    await createApiMiddleware(createPrivateOptions())(
      createRequest({ host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api' }),
      res as unknown as Response,
      next
    );

    expect(next).toHaveBeenCalledWith(refused);
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe('server login that can bypass RLS', () => {
  const env = process.env.NODE_ENV;

  beforeEach(() => {
    svcCache.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    svcCache.clear();
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
    jest.restoreAllMocks();
  });

  const request = () => createRequest({
    host: 'admin.localhost', 'X-Database-Id': 'db-123', 'X-Api-Name': 'customer-api'
  });

  const poolWithPrivilegedLogin = () => {
    const query = jest.fn(async (sql: string, params: unknown[]) => {
      if (sql === SERVER_LOGIN_VALIDATION_SQL) {
        return { rows: [{ rolname: 'deploy_superuser', reason: 'superuser or BYPASSRLS' }] };
      }
      if (sql.includes('pg_catalog.pg_roles')) return { rows: [] };
      if (Array.isArray(params[0])) {
        return { rows: (params[0] as string[]).map((schema_name) => ({ schema_name })) };
      }
      if (sql.includes('function_resolution.database_export_catalog')) return { rows: [{ schema_name: 'api_public' }] };
      return { rows: [{
        api_id: 'api-123', database_id: 'db-123', role_name: 'authenticated',
        anon_role: 'anonymous', is_public: false, schemas: ['api_public']
      }] };
    });
    mockGetPgPool.mockReturnValue({ query } as unknown as Pool);
    return query;
  };

  it('answers 500 in production and caches nothing', async () => {
    process.env.NODE_ENV = 'production';
    poolWithPrivilegedLogin();
    const res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    const next = jest.fn();

    await createApiMiddleware(createPrivateOptions())(request(), res as unknown as Response, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(next).not.toHaveBeenCalled();
    expect(svcCache.size).toBe(0);
  });

  it('rejects with SERVER_LOGIN_FORBIDDEN in production', async () => {
    process.env.NODE_ENV = 'production';
    poolWithPrivilegedLogin();
    await expect(getApiConfig(createPrivateOptions(), request())).rejects.toMatchObject({
      code: 'SERVER_LOGIN_FORBIDDEN', login: 'deploy_superuser'
    });
  });

  it('serves outside production', async () => {
    process.env.NODE_ENV = 'development';
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    poolWithPrivilegedLogin();
    await expect(getApiConfig(createPrivateOptions(), request())).resolves.toMatchObject({
      roleName: 'authenticated', anonRole: 'anonymous'
    });
  });
});
