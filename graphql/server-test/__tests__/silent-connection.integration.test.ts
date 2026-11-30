/**
 * A database connection can go silent without being closed: the database
 * host vanished, a failover left the old address black-holed, a NAT entry
 * expired, or PostgreSQL stopped answering. Nothing arrives on it, not even
 * an error, so a request using it waits until the server gives up on the
 * connection. That must happen at the pool's query deadline, and the server
 * must go on serving from fresh connections.
 *
 * The server reaches PostgreSQL through a proxy that can stop relaying on
 * its open connections while leaving them open; connections made afterwards
 * work normally.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=silent-connection.integration
 */

import { getEnvOptions } from '@constructive-io/graphql-env';
import net from 'net';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const shared = (...segments: string[]) => path.join(sharedSeedRoot, ...segments);
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const HOST = 'app.test.constructive.io';
const QUERY_TIMEOUT_MS = 1500;

/** A TCP relay whose open connections can be made to swallow everything. */
const startProxy = async (target: { host: string; port: number }) => {
  const pairs = new Set<{ client: net.Socket; upstream: net.Socket; silent: boolean }>();
  const server = net.createServer((client) => {
    const upstream = net.connect(target.port, target.host);
    const pair = { client, upstream, silent: false };
    pairs.add(pair);
    client.on('data', (chunk) => { if (!pair.silent) upstream.write(chunk); });
    upstream.on('data', (chunk) => { if (!pair.silent) client.write(chunk); });
    const close = () => {
      pairs.delete(pair);
      client.destroy();
      upstream.destroy();
    };
    for (const socket of [client, upstream]) {
      socket.on('end', close);
      socket.on('close', close);
      socket.on('error', close);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    /** Drop everything on the connections open now; return how many. */
    silence: () => {
      for (const pair of pairs) pair.silent = true;
      return pairs.size;
    },
    close: async () => {
      for (const pair of pairs) {
        pair.client.destroy();
        pair.upstream.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
};

describe('a database connection that goes silent', () => {
  let proxy: Awaited<ReturnType<typeof startProxy>>;
  let pg: PgTestClient;
  let db: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;

  const probe = () =>
    request
      .post('/graphql')
      .set('Host', HOST)
      .send({ query: '{ connectionLossProbe(seconds: 0) }' });
  const served = (response: { body: { errors?: unknown[]; data?: { connectionLossProbe?: string } } }) =>
    !response.body.errors && response.body.data?.connectionLossProbe === 'done';

  beforeAll(async () => {
    // The database the test clients connect to, resolved as they resolve it.
    const { host = 'localhost', port = 5432 } = getEnvOptions().pg ?? {};
    proxy = await startProxy({ host, port: Number(port) });
    ({ pg, db, request, teardown } = await getConnections(
      {
        schemas: ['simple-pets-public', 'simple-pets-pets-public'],
        authRole: 'anonymous',
        server: {
          useRouting: true,
          api: {
            isPublic: true,
            metaSchemas: [
              'catalog_private',
              'routing_public',
              'apps_public',
              'metaschema_public',
              'metaschema_modules_public'
            ]
          },
          pg: { host: '127.0.0.1', port: proxy.port, pool: { queryTimeoutMillis: QUERY_TIMEOUT_MS } }
        }
      },
      [
        seed.pgpm(pgpmWorkspace),
        seed.sqlfile([
          shared('app-schemas', 'simple-pets', 'schema.sql'),
          shared('scoped', 'test-data.sql'),
          shared('app-schemas', 'simple-pets', 'test-data.sql'),
          path.join(__dirname, '..', '__fixtures__', 'seed', 'connection-loss', 'probe.sql')
        ])
      ]
    ));
  });

  beforeEach(async () => {
    await pg.beforeEach();
    await db.beforeEach();
  });
  afterEach(async () => {
    await db.afterEach();
    await pg.afterEach();
  });
  afterAll(async () => {
    await teardown?.();
    await proxy?.close();
  });

  it('answers within the query deadline and serves from fresh connections', async () => {
    const warm = await probe();
    expect(served(warm)).toBe(true);

    expect(proxy.silence()).toBeGreaterThan(0);

    // Every connection the server holds now swallows its queries. Each
    // request must still be answered: a request can only wait out the deadline
    // on the connections it is handed, and each one it spends is discarded.
    // Until then the answer is a refusal the client is told to retry.
    const started = Date.now();
    let attempts = 0;
    for (;;) {
      attempts++;
      const attemptStarted = Date.now();
      const response = await probe();
      expect(Date.now() - attemptStarted).toBeLessThan(QUERY_TIMEOUT_MS * 6);
      if (served(response)) break;
      expect(response.status).toBe(503);
      expect(response.headers['retry-after']).toBeDefined();
      expect(response.body.errors?.[0]?.extensions?.code).toBe('SERVICE_UNAVAILABLE');
      expect(attempts).toBeLessThan(8);
    }
    expect(Date.now() - started).toBeLessThan(30000);

    // Later requests go through new connections, which relay normally.
    expect(served(await probe())).toBe(true);
  });
});
