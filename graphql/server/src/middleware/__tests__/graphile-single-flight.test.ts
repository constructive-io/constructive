const mockCacheGet = jest.fn();
const mockCacheGraphileInstance = jest.fn();
const mockCreateGraphileInstance = jest.fn();
const mockMakeIntrospectionWiring = jest.fn();
const mockCreateGrafastCacheLimitsPreset = jest.fn();
const mockRoutingQuery = jest.fn();

jest.mock('graphile-cache', () => ({
  cacheGraphileInstance: mockCacheGraphileInstance,
  createGraphileInstance: mockCreateGraphileInstance,
  disposeUncachedEntry: jest.requireActual('graphile-cache').disposeUncachedEntry,
  cacheEvents: { onEviction: jest.fn() },
  graphileCache: {
    get: mockCacheGet,
    delete: jest.fn(), clear: jest.fn()
  }
}));

jest.mock('@pgpmjs/server-utils', () => ({
  svcCache: { delete: jest.fn(), clear: jest.fn() }
}));

jest.mock('graphile-settings', () => ({
  createConstructivePreset: jest.fn(() => ({})),
  createGrafastCacheLimitsPreset: mockCreateGrafastCacheLimitsPreset
}));

jest.mock('../graphile-introspection', () => ({
  makeIntrospectionWiring: mockMakeIntrospectionWiring
}));

jest.mock('../routing', () => ({
  ...jest.requireActual('../routing'),
  activeRoutingPool: () => ({ query: mockRoutingQuery })
}));

const mockGetApiConfig = jest.fn();
jest.mock('../api', () => ({
  getApiConfig: mockGetApiConfig,
  isApiError: (result: { errorHtml?: unknown } | null | undefined) =>
    !!result && typeof result.errorHtml === 'string'
}));

import { errors } from '@constructive-io/errors';
import { Logger } from '@pgpmjs/logger';
import type { Request, Response } from 'express';
import { grafast } from 'grafast';
import { buildSchema, defaultPreset } from 'graphile-build';

import { clearGenerations, evictAllServiceKeys, evictServiceKey, generationOf } from '../cache-generation';
import {
  clearInFlightMap,
  getInFlightCount,
  graphile
} from '../graphile';

const makeRequest = (): Request =>
  ({
    requestId: 'request-id',
    svc_key: 'service-key',
    api: {
      tenantPool: {},
      anonRole: 'anonymous',
      roleName: 'authenticated',
      schema: ['app_public'],
      databaseId: 'database-id'
    },
    get: jest.fn((): undefined => undefined)
  }) as unknown as Request;

describe('graphile single-flight handler creation', () => {
  beforeEach(() => {
    clearInFlightMap();
    clearGenerations();
    mockCacheGet.mockReset().mockReturnValue(undefined);
    mockCacheGraphileInstance.mockReset().mockResolvedValue(undefined);
    mockCreateGraphileInstance.mockReset().mockResolvedValue({
      handler: jest.fn()
    });
    mockMakeIntrospectionWiring.mockReset();
    mockGetApiConfig.mockReset();
    mockCreateGrafastCacheLimitsPreset.mockReset().mockReturnValue({
      plugins: [{ name: 'GrafastCacheLimitsPlugin', version: '1.0.0' }]
    });
  });

  it('coalesces requests while the handler build is pending', async () => {
    let releaseBuild!: () => void;
    const buildReady = new Promise<void>((resolve) => {
      releaseBuild = resolve;
    });
    mockCreateGraphileInstance.mockImplementation(async () => {
      await buildReady;
      return { handler: jest.fn() };
    });
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });

    const middleware = graphile({
      graphile: {
        grafastCache: { queryCacheMaxLength: 16 },
        preset: {
          gather: {
            pgIdentifiers: 'unqualified'
          }
        }
      }
    } as any);
    const response = { headersSent: false } as unknown as Response;
    const next = jest.fn();
    const first = middleware(makeRequest(), response, next);

    // Let the first request enter the registered creation promise before the
    // second request checks the in-flight map.
    await Promise.resolve();
    expect(getInFlightCount()).toBe(1);

    const second = middleware(makeRequest(), response, next);
    expect(getInFlightCount()).toBe(1);

    releaseBuild();
    await Promise.all([first, second]);

    expect(mockMakeIntrospectionWiring).toHaveBeenCalledTimes(1);
    expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(1);
    expect(mockCreateGrafastCacheLimitsPreset).toHaveBeenCalledWith({
      queryCacheMaxLength: 16
    });
    expect(mockCreateGraphileInstance.mock.calls[0][0].preset.extends).toContainEqual({
      plugins: [{ name: 'GrafastCacheLimitsPlugin', version: '1.0.0' }]
    });
    expect(mockCacheGraphileInstance).toHaveBeenCalledTimes(1);
    expect(getInFlightCount()).toBe(0);
    expect(mockCreateGraphileInstance.mock.calls[0][0].preset.gather).toEqual({
      pgIdentifiers: 'unqualified',
      pgMultipassIntrospection: true
    });
  });

  it.each([false, true])('wires _meta.apis to the routed database (platform=%s)', async (platform) => {
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, plugins: [] });
    const req = makeRequest();
    Object.assign(req, {
      databaseId: 'not-the-routed-database',
      constructive: { useModule: async () => ({ platform }) }
    });
    await graphile({})(req, { headersSent: false } as Response, jest.fn());
    const preset = mockCreateGraphileInstance.mock.calls[0][0].preset;
    const { MetaSchemaPreset } = jest.requireActual('graphile-settings');
    const schema = buildSchema({ extends: [defaultPreset, MetaSchemaPreset] }, {
      pgRegistry: { pgCodecs: {}, pgResources: {}, pgRelations: {} },
    } as GraphileBuild.BuildInput);
    const auth = { name: 'auth', url: 'https://auth.example.com/graphql', kind: 'graphql', tags: ['module:users'] };
    const storage = { name: 'storage', url: 'https://storage.example.com/graphql', kind: 'graphql', tags: ['module:storage'] };
    mockRoutingQuery.mockReset().mockResolvedValue({ rows: [auth, storage] });
    const source = '{ _meta { apis { name url kind tags } } }';
    const contextValue = await preset.grafast.context({ expressv4: { req } });
    expect(mockRoutingQuery).not.toHaveBeenCalled();
    expect(await grafast({ schema, source, contextValue })).toEqual({
      data: { _meta: { apis: [auth, storage] } }
    });
    expect(mockRoutingQuery).toHaveBeenCalledWith(expect.stringContaining('function_resolution.database_endpoints($1)'), ['database-id']);
  });

  it('never hands coalesced waiters a handler the cache rejected', async () => {
    let releaseBuild!: () => void;
    const buildReady = new Promise<void>((resolve) => {
      releaseBuild = resolve;
    });
    const handler = jest.fn();
    mockCreateGraphileInstance.mockImplementation(async () => {
      await buildReady;
      return { handler };
    });
    const budgetError = new Error('over the graphile cache budget');
    mockCacheGraphileInstance.mockRejectedValue(budgetError);
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });

    const middleware = graphile({ graphile: {} } as any);
    const response = { headersSent: true } as unknown as Response;
    const next = jest.fn();
    const first = middleware(makeRequest(), response, next);
    await Promise.resolve();
    const second = middleware(makeRequest(), response, next);
    expect(getInFlightCount()).toBe(1);

    releaseBuild();
    await Promise.all([first, second]);

    expect(handler).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
    for (const [error] of next.mock.calls) {
      expect(error.message).toContain(budgetError.message);
    }
    expect(getInFlightCount()).toBe(0);
  });

  it('masks a failed handler build and logs the error under the returned ID', async () => {
    const cause = new Error('permission denied for schema tenant_private');
    mockCreateGraphileInstance.mockRejectedValueOnce(cause);
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const next = jest.fn();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    try {
      const middleware = graphile({ graphile: {} } as any);
      await middleware(makeRequest(), { headersSent: false, status } as unknown as Response, next);

      expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(1);
      expect(status).toHaveBeenCalledWith(200);
      expect(next).not.toHaveBeenCalled();
      const [payload] = json.mock.calls[0];
      expect(payload).toEqual({
        errors: [{
          message: 'An unexpected error occurred.',
          extensions: { code: 'INTERNAL_FAILURE', class: 'internal', http: 500, errorId: expect.stringMatching(/^[0-9a-f]{16}$/) }
        }]
      });
      const { errorId } = payload.errors[0].extensions;
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining(`[graphql-error:${errorId}]`),
        expect.objectContaining({ message: expect.stringContaining(cause.message) })
      );
    } finally {
      logError.mockRestore();
    }
  });

  it.each(['database flush', 'listener recovery'])('rejects a stale pending build after %s and serves a fresh rebuild', async (reason) => {
    let releaseFirstBuild!: () => void;
    const firstBuildReady = new Promise<void>((resolve) => {
      releaseFirstBuild = resolve;
    });
    const staleHandler = jest.fn();
    const freshHandler = jest.fn();
    const release = jest.fn().mockResolvedValue(undefined);
    mockCreateGraphileInstance
      .mockImplementationOnce(async () => {
        await firstBuildReady;
        return { handler: staleHandler, pgl: { release } };
      })
      .mockImplementationOnce(async () => ({ handler: freshHandler, pgl: { release } }));
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });
    const resolved = { ...makeRequest().api, schema: ['app_public', 'app_new'] };
    mockGetApiConfig.mockResolvedValue(resolved);

    const middleware = graphile({ graphile: {} } as any);
    const response = { headersSent: false } as unknown as Response;
    const next = jest.fn();
    const req = makeRequest();
    const pending = middleware(req, response, next);
    await Promise.resolve();
    expect(getInFlightCount()).toBe(1);

    if (reason === 'listener recovery') evictAllServiceKeys();
    else evictServiceKey('service-key');
    releaseFirstBuild();
    await pending;

    // The stale build is released, never admitted or served.
    expect(release).toHaveBeenCalledTimes(1);
    expect(staleHandler).not.toHaveBeenCalled();
    // The request resolved its service again and was served by the new build.
    expect(mockGetApiConfig).toHaveBeenCalledTimes(1);
    expect(req.api).toBe(resolved);
    expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(2);
    expect(mockCacheGraphileInstance).toHaveBeenCalledTimes(1);
    expect(freshHandler).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    expect(getInFlightCount()).toBe(0);
  });

  it('re-resolves a request whose API was read before listener recovery', async () => {
    const req = makeRequest();
    req.apiGeneration = generationOf(req.svc_key!);
    evictAllServiceKeys();
    const fresh = { ...req.api, schema: ['fresh_schema'] };
    mockGetApiConfig.mockImplementation(async () => {
      req.apiGeneration = generationOf(req.svc_key!);
      return fresh;
    });
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    const next = jest.fn();
    await graphile({ graphile: {} } as any)(req, { headersSent: false } as Response, next);
    expect(mockGetApiConfig).toHaveBeenCalledTimes(1);
    expect(req.api).toBe(fresh);
    expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it('answers a retryable 503 when the service keeps changing during every build', async () => {
    const handler = jest.fn();
    const release = jest.fn().mockResolvedValue(undefined);
    mockCreateGraphileInstance.mockImplementation(async () => {
      // Every build sees an eviction land before it is admitted.
      evictServiceKey('service-key');
      return { handler, pgl: { release } };
    });
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });
    mockGetApiConfig.mockImplementation(async () => makeRequest().api);

    const middleware = graphile({ graphile: {} } as any);
    const set = jest.fn();
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const response = { headersSent: false, set, status } as unknown as Response;
    const next = jest.fn();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await middleware(makeRequest(), response, next);

    expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(3);
    expect(mockGetApiConfig).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledTimes(3);
    expect(handler).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    // A refusal the client retries, not a masked internal error under HTTP 200.
    expect(status).toHaveBeenCalledWith(503);
    expect(set).toHaveBeenCalledWith({ 'Retry-After': '2' });
    const [error] = json.mock.calls[0][0].errors;
    expect(error.extensions).toEqual(
      expect.objectContaining({ code: 'SCHEMA_BUILD_UNAVAILABLE', http: 503, requestId: 'request-id' })
    );
    expect(error.extensions.errorId).toBeUndefined();
    // The service cache key stays in the log, never in what the client is sent.
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('service-key');
    expect(logError).not.toHaveBeenCalled();
    logError.mockRestore();
    expect(getInFlightCount()).toBe(0);
  });

  it('releases a discarded build whose realtime teardown fails, and still rebuilds for the request', async () => {
    let releaseFirstBuild!: () => void;
    const firstBuildReady = new Promise<void>((resolve) => {
      releaseFirstBuild = resolve;
    });
    const release = jest.fn().mockResolvedValue(undefined);
    const stop = jest.fn().mockRejectedValue(new Error('realtime already closed'));
    const freshHandler = jest.fn();
    mockCreateGraphileInstance
      .mockImplementationOnce(async () => {
        await firstBuildReady;
        return { handler: jest.fn(), pgl: { release }, realtimeManager: { stop } };
      })
      .mockImplementationOnce(async () => ({ handler: freshHandler, pgl: { release } }));
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    mockGetApiConfig.mockResolvedValue(makeRequest().api);

    const middleware = graphile({ graphile: {} } as any);
    const next = jest.fn();
    const pending = middleware(makeRequest(), { headersSent: false } as unknown as Response, next);
    await Promise.resolve();
    evictServiceKey('service-key');
    releaseFirstBuild();
    await pending;

    expect(stop).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(freshHandler).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it('answers 404 when the service no longer resolves after its build was invalidated', async () => {
    const handler = jest.fn();
    mockCreateGraphileInstance.mockImplementation(async () => {
      evictServiceKey('service-key');
      return { handler, pgl: { release: jest.fn().mockResolvedValue(undefined) } };
    });
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    mockGetApiConfig.mockResolvedValue(null);

    const send = jest.fn();
    const status = jest.fn(() => ({ send }));
    const middleware = graphile({ graphile: {} } as any);
    const next = jest.fn();
    await middleware(makeRequest(), { headersSent: false, status } as unknown as Response, next);

    expect(status).toHaveBeenCalledWith(404);
    expect(send.mock.calls[0][0]).toContain('API not found');
    expect(handler).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('names the field when two fields of one name stop the schema from building', async () => {
    mockCreateGraphileInstance.mockRejectedValue(
      new Error(
        "A naming conflict has occurred - two entities have tried to define the same key 'notes'.\n\n  The first entity was:\n\n    Adding attribute-based filtering"
      )
    );
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });

    const middleware = graphile({ graphile: {} } as any);
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const response = { headersSent: false, set: jest.fn(), status } as unknown as Response;
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await middleware(makeRequest(), response, jest.fn());
    logError.mockRestore();

    const [error] = json.mock.calls[0][0].errors;
    expect(error.message).toContain("both named 'notes'");
    expect(error.extensions).toEqual(expect.objectContaining({ code: 'SCHEMA_NAME_CONFLICT', http: 500 }));
  });

  it('keeps a failed re-resolution out of what the client is sent', async () => {
    mockCreateGraphileInstance.mockImplementation(async () => {
      evictServiceKey('service-key');
      return { handler: jest.fn(), pgl: { release: jest.fn().mockResolvedValue(undefined) } };
    });
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    mockGetApiConfig.mockRejectedValue(new Error('no schemas in [tenant_private] for database 0f2c…'));

    const middleware = graphile({ graphile: {} } as any);
    const next = jest.fn();
    await middleware(makeRequest(), { headersSent: true } as unknown as Response, next);

    const message: string = next.mock.calls[0][0].message;
    expect(message).toBe('Failed to create handler for this API: the service could not be resolved again');
    expect(message).not.toContain('service-key');
    expect(message).not.toContain('tenant_private');
  });

  it('answers a retryable 503 with Retry-After: 2 when re-resolving the service keeps changing', async () => {
    const handler = jest.fn();
    const release = jest.fn().mockResolvedValue(undefined);
    mockCreateGraphileInstance.mockImplementationOnce(async () => {
      evictServiceKey('service-key');
      return { handler, pgl: { release } };
    });
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });
    mockGetApiConfig.mockRejectedValueOnce(errors.SCHEMA_BUILD_UNAVAILABLE());

    const middleware = graphile({ graphile: {} } as any);
    const set = jest.fn();
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const response = { headersSent: false, set, status } as unknown as Response;
    const next = jest.fn();
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    try {
      await middleware(makeRequest(), response, next);

      expect(handler).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      expect(status).toHaveBeenCalledWith(503);
      expect(set).toHaveBeenCalledWith({ 'Retry-After': '2' });
      const [error] = json.mock.calls[0][0].errors;
      expect(error.extensions).toEqual(
        expect.objectContaining({ code: 'SCHEMA_BUILD_UNAVAILABLE', http: 503, requestId: 'request-id' })
      );
      expect(error.extensions.errorId).toBeUndefined();
      expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('service-key');
      expect(logError).not.toHaveBeenCalled();
    } finally {
      logError.mockRestore();
    }
  });

  it('does not spend a handler build resolution when flushed before entering graphile', async () => {
    const req = makeRequest();
    req.apiGeneration = generationOf(req.svc_key!);
    // Flushed during upstream middleware (e.g. auth) before graphile runs.
    evictServiceKey(req.svc_key!);

    const handler = jest.fn();
    const release = jest.fn().mockResolvedValue(undefined);
    // After the pre-build refresh, builds 1 and 2 are invalidated, build 3 succeeds.
    mockCreateGraphileInstance
      .mockImplementationOnce(async () => {
        evictServiceKey('service-key');
        return { handler: jest.fn(), pgl: { release } };
      })
      .mockImplementationOnce(async () => {
        evictServiceKey('service-key');
        return { handler: jest.fn(), pgl: { release } };
      })
      .mockImplementationOnce(async () => ({ handler, pgl: { release } }));
    mockMakeIntrospectionWiring.mockReturnValue({
      pgService: {},
      pgMultipassIntrospection: true,
      plugins: []
    });
    mockGetApiConfig.mockImplementation(async () => {
      req.apiGeneration = generationOf(req.svc_key!);
      return makeRequest().api;
    });

    const middleware = graphile({ graphile: {} } as any);
    const set = jest.fn();
    const json = jest.fn();
    const status = jest.fn(() => ({ json }));
    const next = jest.fn();

    await middleware(req, { headersSent: false, set, status } as unknown as Response, next);

    expect(mockCreateGraphileInstance).toHaveBeenCalledTimes(3);
    expect(mockGetApiConfig).toHaveBeenCalledTimes(3);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });
});
