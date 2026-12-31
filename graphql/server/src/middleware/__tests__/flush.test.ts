import { corsLoader } from '@constructive-io/express-context';
import { ConstructiveOptions } from '@constructive-io/graphql-types';
import { svcCache } from '@pgpmjs/server-utils';
import { EventEmitter } from 'events';
import { graphileCache } from 'graphile-cache';
import {
  clearStorageModuleCache,
  loadAllStorageModules,
  resolveStorageConfigFromCodec,
} from 'graphile-presigned-url-plugin';
import type { PoolClient } from 'pg';

import { Server } from '../../server';
import { clearGenerations, evictAllServiceKeys, generationOf } from '../cache-generation';
import { flushAllServices, flushService } from '../flush';

const mockRoutingQuery = jest.fn();
jest.mock('pg-cache', () => ({
  ...jest.requireActual('pg-cache'),
  getPgPool: () => ({ query: mockRoutingQuery }),
}));

const DATABASE_ID = '00000000-0000-0000-0000-000000000001';

describe('flushService and flushAllServices', () => {
  beforeEach(() => {
    clearStorageModuleCache();
    mockRoutingQuery.mockReset();
    mockRoutingQuery.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  afterEach(() => {
    clearStorageModuleCache();
  });

  it('drops every host the database resolved to, including one it no longer lists', async () => {
    svcCache.set('gone.example.com', { databaseId: DATABASE_ID } as any);
    graphileCache.set('gone.example.com', { cached: true, heapBytes: 1 } as any);
    svcCache.set('other.example.com', { databaseId: 'other-database' } as any);
    graphileCache.set('other.example.com', { cached: true, heapBytes: 1 } as any);
    mockRoutingQuery.mockResolvedValue({ rows: [], rowCount: 0 });
    const server = Object.create(Server.prototype) as Server;
    Object.assign(server, { opts: { api: { isPublic: true } } });
    try {
      await server.flush(DATABASE_ID);
      expect(svcCache.get('gone.example.com')).toBeUndefined();
      expect(graphileCache.get('gone.example.com')).toBeUndefined();
      expect(svcCache.get('other.example.com')).toBeDefined();
      expect(graphileCache.get('other.example.com')).toBeDefined();
    } finally {
      for (const key of ['gone.example.com', 'other.example.com']) {
        svcCache.delete(key);
        graphileCache.delete(key);
      }
    }
  });

  it('refreshes warm storage discovery through the notification flush path', async () => {
    const row = (scope: string) => ({
      id: `${scope}-module`,
      scope,
      buckets_schema: 'tenant_storage',
      buckets_table: `${scope}_buckets`,
      files_schema: 'tenant_storage',
      files_table: `${scope}_files`,
    });
    // Exercise the real listener and Server.flush without opening sockets.
    // Empty routing rows must not prevent storage discovery invalidation.
    const server = Object.create(Server.prototype) as Server;
    Object.assign(server, { opts: { api: { isPublic: true } } });
    const listener = Object.assign(new EventEmitter(), {
      query: jest.fn().mockResolvedValue({ rows: [] }),
    });
    const flush = jest.spyOn(server, 'flush');
    server.listenForChanges(
      null,
      listener as unknown as PoolClient,
      jest.fn()
    );
    await Promise.resolve();

    let rows = [row('app')];
    const client = { query: jest.fn(async () => ({ rows })) };
    const other = { query: jest.fn(async () => ({ rows: [row('other')] })) };
    await loadAllStorageModules(client, DATABASE_ID);
    const otherModules = await loadAllStorageModules(other, 'other-database');
    rows = [...rows, row('data_room')];

    expect(listener.query).toHaveBeenCalledWith('LISTEN "schema:update"');
    listener.emit('notification', {
      channel: 'schema:update',
      payload: DATABASE_ID,
    });
    expect(flush).toHaveBeenCalledWith(DATABASE_ID);
    await flush.mock.results[0].value;
    await server.removeEventListener();
    expect(mockRoutingQuery).toHaveBeenCalledWith(expect.any(String), [
      DATABASE_ID,
    ]);

    const modules = await loadAllStorageModules(client, DATABASE_ID);
    expect(
      resolveStorageConfigFromCodec(
        {
          name: 'data_room_files',
          extensions: { pg: { schemaName: 'tenant_storage' } },
        },
        modules
      )?.id
    ).toBe('data_room-module');
    expect(await loadAllStorageModules(other, 'other-database')).toBe(
      otherModules
    );
    expect(other.query).toHaveBeenCalledTimes(1);
  });

  // A host evicted by a flush is rebuilt from the settings loaders. If their
  // cached copy survived the flush, the rebuilt host would keep the old CORS
  // list for as long as it stays cached.
  it.each(['notification', 'listener reconnect'])(
    'makes the next host build read the CORS origins again through the %s flush path',
    async (path) => {
      let origins = ['https://preview.example.com'];
      const routingPool = { query: jest.fn(async () => ({ rows: [{ allowed_origins: origins }] })) };
      const otherPool = { query: jest.fn(async () => ({ rows: [{ allowed_origins: ['https://other.example.com'] }] })) };
      const ctx = (databaseId: string, pool: typeof routingPool) =>
        ({ routingPool: pool, tenantPool: pool, databaseId, apiId: 'auth-api' }) as any;
      corsLoader.invalidate();
      await corsLoader.resolve(ctx(DATABASE_ID, routingPool));
      await corsLoader.resolve(ctx('other-database', otherPool));
      origins = ['https://preview.example.com', 'https://site.example.com'];

      if (path === 'notification') {
        const server = Object.create(Server.prototype) as Server;
        Object.assign(server, { opts: { api: { isPublic: true } } });
        await server.flush(DATABASE_ID);
      } else {
        flushAllServices();
      }

      expect(await corsLoader.resolve(ctx(DATABASE_ID, routingPool))).toEqual(origins);
      expect(routingPool.query).toHaveBeenCalledTimes(2);
      await corsLoader.resolve(ctx('other-database', otherPool));
      expect(otherPool.query).toHaveBeenCalledTimes(path === 'listener reconnect' ? 2 : 1);
    }
  );
});

describe('flushService generation eviction', () => {
  const HOST = 'auth-app.example.com';
  const publicOpts = { api: { isPublic: true } } as ConstructiveOptions;

  beforeEach(() => {
    clearGenerations();
    svcCache.clear();
    graphileCache.clear();
    mockRoutingQuery.mockReset();
  });

  afterEach(() => {
    svcCache.clear();
    graphileCache.clear();
    clearGenerations();
  });

  const deferredHostnames = () => {
    let resolve!: (value: { rows: Array<{ hostname: string }>; rowCount: number }) => void;
    mockRoutingQuery.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    return (...hostnames: string[]) => resolve({
      rows: hostnames.map((hostname) => ({ hostname })),
      rowCount: hostnames.length
    });
  };

  it('evicts a cached hostname only once across the api_hostnames await boundary', async () => {
    svcCache.set(HOST, { databaseId: DATABASE_ID } as any);
    graphileCache.set(HOST, { cached: true, heapBytes: 1 } as any);
    const resolveHostnames = deferredHostnames();

    const before = generationOf(HOST);
    const flushing = flushService(publicOpts, DATABASE_ID);

    // Synchronous eviction already dropped the cached entry and bumped generation once.
    const afterSyncEvict = generationOf(HOST);
    expect(afterSyncEvict).toBe(before + 1);
    expect(svcCache.get(HOST)).toBeUndefined();
    expect(graphileCache.get(HOST)).toBeUndefined();

    // A request arriving during the SQL await reads post-commit state and re-populates cache.
    const postCommitEntry = { databaseId: DATABASE_ID, fresh: true } as any;
    svcCache.set(HOST, postCommitEntry);

    resolveHostnames(HOST);
    await flushing;

    // A single flushService call must not bump generation a second time or drop the post-commit entry.
    expect(generationOf(HOST)).toBe(afterSyncEvict);
    expect(svcCache.get(HOST)).toBe(postCommitEntry);
  });

  it('still evicts a cold hostname returned by api_hostnames once and deduplicates duplicate rows', async () => {
    const resolveHostnames = deferredHostnames();

    const before = generationOf(HOST);
    const flushing = flushService(publicOpts, DATABASE_ID);
    // Cold key was not in svcCache at flush start, so generation hasn't moved yet.
    expect(generationOf(HOST)).toBe(before);

    // Pre-commit lookup finishes during the SQL await and populates svcCache with stale data.
    svcCache.set(HOST, { databaseId: DATABASE_ID, stale: true } as any);

    resolveHostnames(HOST, HOST);
    await flushing;

    expect(generationOf(HOST)).toBe(before + 1);
    expect(svcCache.get(HOST)).toBeUndefined();
  });

  it('prevents an older in-flight flush from evicting a hostname rebuilt after a newer flush', async () => {
    const resolveFirst = deferredHostnames();
    const resolveSecond = deferredHostnames();

    // Flush #1 starts while HOST is cold.
    const flush1 = flushService(publicOpts, DATABASE_ID);
    // A request caches HOST after commit #1.
    svcCache.set(HOST, { databaseId: DATABASE_ID, version: 1 } as any);

    // Flush #2 arrives for commit #2 and evicts HOST synchronously.
    const flush2 = flushService(publicOpts, DATABASE_ID);
    const genAfterFlush2 = generationOf(HOST);
    expect(svcCache.get(HOST)).toBeUndefined();

    // A new request reads post-commit #2 state and caches HOST under genAfterFlush2.
    const postCommit2 = { databaseId: DATABASE_ID, version: 2 } as any;
    svcCache.set(HOST, postCommit2);

    // Both api_hostnames queries finish out of order.
    resolveFirst(HOST);
    await flush1;
    expect(generationOf(HOST)).toBe(genAfterFlush2);
    expect(svcCache.get(HOST)).toBe(postCommit2);

    resolveSecond(HOST);
    await flush2;
    expect(generationOf(HOST)).toBe(genAfterFlush2);
    expect(svcCache.get(HOST)).toBe(postCommit2);
  });

  it('still evicts an entry cached between two sequential flushes when the second flush started while cold', async () => {
    const resolveFirst = deferredHostnames();
    const resolveSecond = deferredHostnames();

    // Flush #1 evicts cached HOST synchronously (gen 0 -> 1).
    svcCache.set(HOST, { databaseId: DATABASE_ID, version: 0 } as any);
    const flush1 = flushService(publicOpts, DATABASE_ID);
    const genAfterFlush1 = generationOf(HOST);
    expect(svcCache.get(HOST)).toBeUndefined();

    // Flush #2 arrives for commit #2 while HOST is absent from svcCache (pre-commit #2 lookup still in flight).
    const flush2 = flushService(publicOpts, DATABASE_ID);
    // That pre-commit #2 lookup finishes before flush #2's api_hostnames returns.
    svcCache.set(HOST, { databaseId: DATABASE_ID, version: 1 } as any);

    // Flush #1 finishes: HOST was already evicted by flush #1, so flush #1 doesn't touch it.
    resolveFirst(HOST);
    await flush1;
    expect(generationOf(HOST)).toBe(genAfterFlush1);

    // Flush #2 finishes: HOST has NOT been evicted since flush #2 started, so flush #2 MUST evict it.
    resolveSecond(HOST);
    await flush2;
    expect(generationOf(HOST)).toBeGreaterThan(genAfterFlush1);
    expect(svcCache.get(HOST)).toBeUndefined();
  });

  it('does not re-evict after listener reconnect already invalidated all keys', async () => {
    const resolveHostnames = deferredHostnames();

    const flushing = flushService(publicOpts, DATABASE_ID);
    evictAllServiceKeys();
    const genAfterReconnect = generationOf(HOST);
    const postReconnect = { databaseId: DATABASE_ID, fresh: true } as any;
    svcCache.set(HOST, postReconnect);

    resolveHostnames(HOST);
    await flushing;

    expect(generationOf(HOST)).toBe(genAfterReconnect);
    expect(svcCache.get(HOST)).toBe(postReconnect);
  });
});
