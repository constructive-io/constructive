import { requestProtectionLoader } from '@constructive-io/express-context';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type { Duplex } from 'stream';
import type supertest from 'supertest';
import WebSocket from 'ws';

import { getConnections, seed } from '../src';
import type { ServerInfo } from '../src/types';

jest.setTimeout(60000);

const HOST = 'app.test.constructive.io';
const DATABASE = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const shared = path.join(__dirname, '../../../__fixtures__/seed');

/**
 * Open WebSockets are admitted against a budget of their own, so sockets that
 * never authenticate cannot refuse the database's HTTP requests, and one client
 * address cannot take every socket. The fixture gives the database
 * `max_concurrent_requests = 2` and `max_queue_wait_ms = 0`.
 */
describe('WebSocket admission', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let server: ServerInfo;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  const open: WebSocket[] = [];
  /** Server-side sockets, which give their admission slots back on `close`. */
  const serverSockets = new Set<Duplex>();

  beforeAll(async () => {
    ({ pg, db, server, request, teardown } = await getConnections({
      schemas: ['simple-pets-public', 'simple-pets-pets-public'],
      server: {
        useRouting: true,
        // One proxy in front, so each test client can present its own address.
        trustProxy: true,
        api: { isPublic: true, metaSchemas: [
          'catalog_private', 'routing_public', 'apps_public', 'metaschema_public', 'metaschema_modules_public'
        ] }
      }
    }, [
      seed.pgpm(path.join(shared, '../..')),
      seed.sqlfile([
        path.join(shared, 'app-schemas/simple-pets/schema.sql'),
        path.join(shared, 'scoped/test-data.sql'),
        path.join(__dirname, '../__fixtures__/seed/websocket.sql')
      ])
    ]));
    server.httpServer.on('upgrade', (_req, socket: Duplex) => {
      serverSockets.add(socket);
      socket.once('close', () => serverSockets.delete(socket));
    });
  });
  afterAll(async () => { await teardown?.(); });
  beforeEach(async () => { await pg.beforeEach(); await db.beforeEach(); });
  afterEach(async () => {
    await Promise.all(open.splice(0).map(socket => new Promise<void>(resolve => {
      if (socket.readyState === WebSocket.CLOSED) return resolve();
      socket.once('close', () => resolve());
      socket.close();
    })));
    const deadline = Date.now() + 5000;
    while (serverSockets.size > 0) {
      if (Date.now() > deadline) throw new Error(`${serverSockets.size} server sockets still open`);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    await db.afterEach();
    await pg.afterEach();
  });

  async function setSocketBudget(limit: number) {
    await pg.query('UPDATE routing_public.database_settings SET max_concurrent_requests = $1 WHERE database_id = $2', [limit, DATABASE]);
    await pg.publish();
    requestProtectionLoader.invalidate(DATABASE);
  }

  /**
   * Connect from `client` and complete the graphql-transport-ws handshake
   * without credentials; resolves `'open'`, or the HTTP status of a refused
   * upgrade, and rejects if the socket fails or closes before the ack. Open
   * sockets are closed after each test.
   */
  function connect(client: string): Promise<'open' | number> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(server.graphqlUrl.replace('http:', 'ws:'), 'graphql-transport-ws', {
        headers: { Host: HOST, 'X-Forwarded-For': client }
      });
      let settled = false;
      const settle = (outcome: () => void) => {
        if (settled) return;
        settled = true;
        outcome();
      };
      let failure: Error | undefined;
      socket.on('error', error => { failure = error; });
      socket.once('unexpected-response', (_req, response) => {
        response.resume();
        socket.terminate();
        settle(() => resolve(response.statusCode ?? 0));
      });
      socket.once('open', () => {
        open.push(socket);
        socket.send(JSON.stringify({ type: 'connection_init' }));
      });
      socket.once('message', data => {
        const message = JSON.parse(data.toString());
        settle(() => message.type === 'connection_ack'
          ? resolve('open')
          : reject(new Error(`Expected connection_ack, got ${data}`)));
      });
      // ws reports an error with a 'close' after it, so this settles both.
      socket.once('close', (code, reason) => {
        settle(() => reject(failure ?? new Error(`Socket closed before connection_ack: ${code} ${reason}`)));
      });
    });
  }

  async function graphqlStatus(): Promise<{ status: number; code?: string }> {
    const response = await request.post('/graphql').set('Host', HOST).send({ query: '{ __typename }' });
    return { status: response.status, code: response.body.errors?.[0]?.extensions?.code };
  }

  it('keeps answering HTTP requests while sockets that never authenticate fill the socket budget', async () => {
    expect(await connect('203.0.113.1')).toBe('open');
    expect(await connect('203.0.113.2')).toBe('open');
    expect(await connect('203.0.113.3')).toBe(429);

    expect(await graphqlStatus()).toEqual({ status: 200, code: undefined });
  });

  it('lets one client address hold at most half of a larger socket budget', async () => {
    await setSocketBudget(20);
    try {
      for (let i = 0; i < 10; i++) expect(await connect('198.51.100.1')).toBe('open');
      expect(await connect('198.51.100.1')).toBe(429);

      for (let i = 0; i < 10; i++) expect(await connect('198.51.100.2')).toBe('open');
      // Twenty sockets fill the database's budget for every other client.
      expect(await connect('198.51.100.3')).toBe(429);

      expect(await graphqlStatus()).toEqual({ status: 200, code: undefined });
    } finally {
      await setSocketBudget(2);
    }
  });
});
