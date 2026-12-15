import { createGraphileInstance, graphileCache, type GraphileCacheEntry } from 'graphile-cache';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const HOST = 'app.test.constructive.io';
const shared = path.join(__dirname, '../../../__fixtures__/seed');

/** The part of graphile-realtime-subscriptions' RealtimeManager this test reads; the cache entry types only stop(). */
interface Manager { readonly nodeId: string; readonly isRunning: boolean; stop(): Promise<void> }
const manager = (entry: GraphileCacheEntry | undefined) => entry?.realtimeManager as Manager | undefined;

/**
 * A realtime handler registers a listener node in the database, which keys the
 * node's change-log cursor and its subscriber rows by the node's id; when the
 * handler stops, it deletes them. Every handler of an API used to get the same
 * id, `graphile-cache:<key>`. The pods of a deployment then shared one cursor,
 * and a handler that stopped (the old pod in a rollout, or the old handler after
 * a rebuild in the same process) deleted the node of the handler replacing it,
 * whose polls failed with "Unknown listener node" until its next heartbeat.
 */
describe('realtime listener nodes of handlers for the same API', () => {
  let pg: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  let runtimeSchema: string;
  let nodeTable: string;

  const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

  async function nodes(cacheKey: string): Promise<string[]> {
    const { rows } = await pg.query(
      `SELECT node_id FROM ${nodeTable} WHERE starts_with(node_id, $1)`,
      [`graphile-cache:${cacheKey}`]
    );
    return rows.map((row: { node_id: string }) => row.node_id).sort();
  }

  beforeAll(async () => {
    ({ pg, request, teardown } = await getConnections({
      schemas: ['simple-pets-public', 'simple-pets-pets-public'],
      server: { useRouting: true, api: { isPublic: true, metaSchemas: [
        'catalog_private', 'routing_public', 'apps_public', 'metaschema_public', 'metaschema_modules_public'
      ] } }
    }, [seed.pgpm(path.join(shared, '../..')), seed.sqlfile([
      path.join(shared, 'app-schemas/simple-pets/schema.sql'), path.join(shared, 'scoped/test-data.sql'),
      path.join(__dirname, '../__fixtures__/seed/websocket.sql'),
      path.join(__dirname, '../__fixtures__/seed/realtime-runtime.sql')
    ])]));

    const runtime = await pg.query(
      `SELECT n.nspname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'touch_listener'`
    );
    const tables = await pg.query(
      `SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relname = 'listener_node' AND c.relkind IN ('r', 'p')`
    );
    expect(runtime.rows).toHaveLength(1);
    expect(tables.rows).toHaveLength(1);
    runtimeSchema = runtime.rows[0].nspname;
    nodeTable = `${ident(tables.rows[0].nspname)}.listener_node`;
  });

  afterAll(async () => {
    // PgServices own their shared LISTEN sessions independently of PostGraphile.
    const services = new Set([...graphileCache.values()].flatMap(
      (entry): readonly { release?: () => unknown }[] => entry.pgl.getResolvedPreset().pgServices ?? []
    ));
    for (const service of services) await service.release?.();
    await teardown?.();
  });

  beforeEach(() => pg.beforeEach());
  afterEach(() => pg.afterEach());

  /** The cached handler that serves the API; the request builds it if no test has yet. */
  async function served(): Promise<GraphileCacheEntry> {
    const response = await request.post('/graphql').set('Host', HOST).send({ query: '{ __typename }' });
    expect(response.status).toBe(200);
    const entry = [...graphileCache.values()].find(candidate => manager(candidate)?.isRunning);
    expect(entry).toBeDefined();
    return entry!;
  }

  /** Another handler for the API's cache key: what a second pod, or a rebuild that overlaps the old handler, creates. */
  const another = (entry: GraphileCacheEntry) => createGraphileInstance({
    preset: entry.pgl.getResolvedPreset(),
    cacheKey: entry.cacheKey,
    enableRealtime: true,
    realtimeSchema: runtimeSchema
  });
  async function dispose(entry: GraphileCacheEntry) {
    await manager(entry)?.stop();
    await entry.pgl.release();
  }
  const drain = (nodeId: string) => pg.query(`SELECT * FROM ${ident(runtimeSchema)}.drain_changes($1, 1)`, [nodeId]);

  it('keeps the node of a replacement handler when the old handler stops', async () => {
    const live = await served();
    const handlers: GraphileCacheEntry[] = [];
    try {
      handlers.push(await another(live));
      handlers.push(await another(live));
      const [old, replacement] = handlers.map(entry => manager(entry)!.nodeId);

      await manager(handlers[0])!.stop();

      await expect(drain(replacement)).resolves.toBeDefined();
      const rows = await nodes(live.cacheKey);
      expect(rows).toContain(replacement);
      expect(rows).not.toContain(old);
    } finally {
      for (const entry of handlers) await dispose(entry);
    }
  });

  it('gives handlers that run side by side separate nodes, so they do not share a cursor', async () => {
    const live = await served();
    const handlers: GraphileCacheEntry[] = [];
    try {
      handlers.push(await another(live));
      handlers.push(await another(live));
      const [a, b] = handlers.map(entry => manager(entry)!.nodeId);
      expect(a).not.toBe(b);
      expect(a.startsWith(`graphile-cache:${live.cacheKey}#`)).toBe(true);
      expect(await nodes(live.cacheKey)).toEqual(expect.arrayContaining([a, b]));
    } finally {
      for (const entry of handlers) await dispose(entry);
    }
  });
});
