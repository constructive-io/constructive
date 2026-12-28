import type { ResolvedPlacement } from '@constructive-io/graphql-types';
import { svcCache } from '@pgpmjs/server-utils';
import type { Request, Response } from 'express';
import { graphileCache } from 'graphile-cache';
import type { Pool } from 'pg';
import { getPgPool, pgCache, registerPgPoolFactory } from 'pg-cache';

import type { ApiOptions } from '../../types';
import { createApiMiddleware, getApiConfig } from '../api';
import { evictAllServiceKeys, generationOf } from '../cache-generation';

const row = (database_id = 'tenant-1'): ResolvedPlacement => ({
  database_id,
  host: 'host-a',
  port: 5433,
  dbname: 'shared-name',
  tls: true,
  credential_secret_ref: 'secret-ref',
  generation: '9007199254740992',
  status: 'active'
});

const request = (databaseId = 'tenant-1'): Request => ({
  protocol: 'http',
  originalUrl: '/graphql',
  path: '/graphql',
  get: (name: string) => ({ host: 'localhost', 'X-Database-Id': databaseId, 'X-Schemata': 'public' }[name])
} as Request);

const setup = (placementRouting?: boolean) => {
  const opts: ApiOptions = {
    pg: { host: 'served', database: 'served', user: 'served-login' },
    routerPg: { host: 'router', placementRouting },
    api: { isPublic: false, anonRole: 'anon', roleName: 'auth', metaSchemas: ['public'] }
  };
  const lookup = jest.fn(async (id: string): Promise<ResolvedPlacement[]> => [row(id)]);
  const factory = jest.fn<Pool, [Parameters<typeof getPgPool>[0]]>((config) => ({
    query: jest.fn(async (sql: string, params: string[]) => {
      if (sql.includes('resolve_placement')) {
        expect(config.host).toBe('router');
        return { rows: await lookup(params[0]) };
      }
      if (sql.includes('information_schema.schemata')) return { rows: [{ schema_name: 'public' }] };
      return { rows: [] };
    }),
    end: jest.fn(async () => {})
  } as unknown as Pool));
  registerPgPoolFactory(factory);
  return { opts, lookup, factory };
};

afterEach(async () => {
  jest.restoreAllMocks();
  evictAllServiceKeys();
  registerPgPoolFactory(undefined);
  pgCache.clear();
  await pgCache.waitForDisposals();
});

it.each([undefined, false])('keeps using the served pool when placement routing is %p', async (enabled) => {
  const { opts, lookup } = setup(enabled);
  expect(await getApiConfig(opts, request())).toMatchObject({ tenantPool: getPgPool(opts.pg) });
  expect(lookup).not.toHaveBeenCalled();
});

it.each([
  ['PLACEMENT_NOT_FOUND', []],
  ['PLACEMENT_INACTIVE', [{ ...row(), status: 'stale' }]],
  ['PLACEMENT_INVALID', [{ ...row(), port: 0 }]],
  ['PLACEMENT_INVALID', [{ ...row(), generation: '' }]]
] as const)('fails closed with %s even after caching a valid placement', async (code, rows) => {
  const { opts, lookup, factory } = setup(true);
  const req = request();
  const { tenantPool } = await getApiConfig(opts, req) as { tenantPool: Pool };
  lookup.mockResolvedValue([...rows]);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
  const next = jest.fn();
  await createApiMiddleware(opts)(req, res, next);
  expect(next).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.json).toHaveBeenCalledWith({ errors: [expect.objectContaining({ extensions: expect.objectContaining({ code }) })] });
  expect(svcCache.has(req.svc_key)).toBe(false);
  expect(tenantPool.end).toHaveBeenCalledTimes(1);
  expect(factory.mock.calls.map(([config]) => config.host)).toEqual(['router', 'host-a']);
});

it('fails closed when the placement lookup fails', async () => {
  const { opts, lookup, factory } = setup(true);
  lookup.mockRejectedValue(new Error('router query failed'));
  await expect(getApiConfig(opts, request())).rejects.toMatchObject({ code: 'PLACEMENT_UNAVAILABLE' });
  expect(factory.mock.calls.map(([config]) => config.host)).toEqual(['router']);
});

it.each([true, false])('rejects an older active placement after seeing a newer inactive one (cached: %p)', async (cached) => {
  const { opts, lookup, factory } = setup(true);
  const req = request();
  const old = { ...row(), generation: '1' };
  lookup.mockResolvedValue([old]);
  if (cached) await expect(getApiConfig(opts, req)).resolves.toMatchObject({ placementGeneration: '1' });

  lookup.mockResolvedValue([{ ...old, generation: '2', status: 'stale' }]);
  await expect(getApiConfig(opts, req)).rejects.toMatchObject({ code: 'PLACEMENT_INACTIVE' });

  lookup.mockResolvedValue([old]);
  await expect(getApiConfig(opts, req)).rejects.toMatchObject({ code: 'PLACEMENT_STALE' });
  expect(factory.mock.calls.map(([config]) => config.host)).toEqual(cached ? ['router', 'host-a'] : ['router']);

  lookup.mockResolvedValue([{ ...old, generation: '2', host: 'host-b' }]);
  await expect(getApiConfig(opts, req)).resolves.toMatchObject({ placementGeneration: '2' });

  lookup.mockResolvedValue([{ ...old, generation: '3', host: 'host-b' }]);
  await expect(getApiConfig(opts, req)).resolves.toMatchObject({ placementGeneration: '3' });
});

it('invalidates routes and obsolete pools when a bigint generation changes', async () => {
  const { opts, lookup, factory } = setup(true);
  opts.routerPg.resolvePlacementCredentials = jest.fn(async () => ({ user: 'tenant-login', password: 'test-password' }));
  const req = request();
  const old = await getApiConfig(opts, req) as { tenantPool: Pool };
  expect(opts.routerPg.resolvePlacementCredentials).toHaveBeenCalledWith('secret-ref', row());
  expect(factory).toHaveBeenCalledWith(expect.objectContaining({
    host: 'host-a', port: 5433, database: 'shared-name', ssl: true, user: 'tenant-login', password: 'test-password'
  }));
  const oldGeneration = generationOf(req.svc_key);
  expect(await getApiConfig(opts, req)).toBe(old);
  expect(lookup).toHaveBeenCalledTimes(2);

  const deleteHandler = jest.spyOn(graphileCache, 'delete');
  lookup.mockResolvedValue([{ ...row(), host: 'host-b', generation: '9007199254740993' }]);
  const moved = await getApiConfig(opts, req) as { tenantPool: Pool };
  expect(moved).toMatchObject({ placementGeneration: '9007199254740993' });
  expect(moved.tenantPool).not.toBe(old.tenantPool);
  expect(old.tenantPool.end).toHaveBeenCalledTimes(1);
  expect(deleteHandler).toHaveBeenCalledWith(req.svc_key);
  expect(generationOf(req.svc_key)).toBeGreaterThan(oldGeneration);

  lookup.mockResolvedValue([row()]);
  await expect(getApiConfig(opts, req)).rejects.toMatchObject({ code: 'PLACEMENT_STALE' });
  await expect(getApiConfig(opts, req)).rejects.toMatchObject({ code: 'PLACEMENT_STALE' });
});

it('keeps simultaneous placements for the same dbname on distinct hosts separate', async () => {
  const { opts, lookup } = setup(true);
  lookup.mockImplementation(async (id) => [{ ...row(id), host: id === 'tenant-1' ? 'host-a' : 'host-b' }]);
  const first = await getApiConfig(opts, request()) as { tenantPool: Pool };
  const second = await getApiConfig(opts, request('tenant-2')) as { tenantPool: Pool };
  expect(first.tenantPool).not.toBe(second.tenantPool);
  expect(await getApiConfig(opts, request())).toBe(first);
});
