import { randomUUID } from 'crypto';
import { graphileCache } from 'graphile-cache';
import { type Client, createClient } from 'graphql-ws';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';
import WebSocket from 'ws';

import { getConnections, seed } from '../src';
import type { ServerInfo } from '../src/types';

jest.setTimeout(60000);

const HOST = 'app.test.constructive.io';
const ALICE = 'bbbbbbbb-0000-4000-8000-000000000002';
const shared = path.join(__dirname, '../../../__fixtures__/seed');
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const SUBSCRIPTION = 'subscription { onRlsNoteChanged { event rowId } }';

interface Subscriber {
  rows: string[];
  errors: unknown[];
  closes: number[];
  connections: number;
  completed: boolean;
}

/**
 * The subscriptions of an API listen on one PostgreSQL connection. When
 * PostgreSQL drops it (a restart, a failover, a terminated backend), every
 * client must be told to reconnect and subscribe again. @dataplan/pg ends only
 * about half of the subscriptions on each topic, and those with an error that
 * graphql-ws clients treat as final; the others it leaves open and silent.
 */
describe('WebSocket subscriptions across a lost PostgreSQL listener connection', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let server: ServerInfo;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  let token: string;
  const clients: Client[] = [];

  async function write(id: string, operation: string) {
    const response = await request.post('/graphql').set('Host', HOST).set('Authorization', `Bearer ${token}`).send({
      query: 'mutation($id: UUID!, $op: String!) { writeRlsNote(input: {noteId: $id, operation: $op}) { result } }',
      variables: { id, op: operation }
    });
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
  }

  async function until(predicate: () => boolean, ms = 10_000) {
    const deadline = Date.now() + ms;
    while (!predicate() && Date.now() < deadline) await pause(20);
    return predicate();
  }

  function subscribe(): Subscriber {
    class Socket extends WebSocket {
      constructor(address: string, protocols: string[]) { super(address, protocols, { headers: { Host: HOST } }); }
    }
    const subscriber: Subscriber = { rows: [], errors: [], closes: [], connections: 0, completed: false };
    const client = createClient({
      url: server.graphqlUrl.replace('http:', 'ws:'),
      webSocketImpl: Socket,
      connectionParams: { Authorization: `Bearer ${token}` },
      retryAttempts: 5,
      retryWait: () => pause(50),
      on: {
        connected: () => { subscriber.connections++; },
        closed: (event) => { subscriber.closes.push((event as { code: number }).code); }
      }
    });
    clients.push(client);
    client.subscribe({ query: SUBSCRIPTION }, {
      next: (result) => {
        const row = (result.data as { onRlsNoteChanged?: { rowId?: string } } | undefined)?.onRlsNoteChanged;
        if (row?.rowId) subscriber.rows.push(row.rowId);
      },
      error: (error) => { subscriber.errors.push(error); },
      complete: () => { subscriber.completed = true; }
    });
    return subscriber;
  }

  /** Update a new note of Alice's until every subscriber reports it. */
  async function deliveredToAll(subscribers: Subscriber[]) {
    const id = randomUUID();
    await write(id, 'INSERT');
    for (let i = 0; i < 50; i++) {
      await write(id, 'UPDATE');
      if (await until(() => subscribers.every(s => s.rows.includes(id)), 200)) return true;
    }
    return false;
  }

  /** Terminate the backend the API's subscriptions listen on, as a restart or failover would. */
  async function dropListener() {
    await pg.query('SELECT pg_stat_clear_snapshot()');
    const { rows } = await pg.query(
      `SELECT count(pg_terminate_backend(pid))::int AS killed FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND query ~* '^LISTEN ' AND query NOT LIKE '%schema:update%'`
    );
    return rows[0].killed as number;
  }

  beforeAll(async () => {
    ({ pg, db, server, request, teardown } = await getConnections({
      schemas: ['simple-pets-public', 'simple-pets-pets-public'],
      server: { useRouting: true, api: { isPublic: true, metaSchemas: [
        'catalog_private', 'routing_public', 'apps_public', 'metaschema_public', 'metaschema_modules_public'
      ] } }
    }, [seed.pgpm(path.join(shared, '../..')), seed.sqlfile([
      path.join(shared, 'app-schemas/simple-pets/schema.sql'), path.join(shared, 'scoped/test-data.sql'),
      path.join(__dirname, '../__fixtures__/seed/websocket.sql'),
      path.join(__dirname, '../__fixtures__/seed/websocket-rls.sql')
    ])]));
    const response = await request.post('/graphql').set('Host', HOST)
      .send({ query: `mutation { issueSession(input: {actor: "${ALICE}"}) { result } }` });
    token = response.body.data.issueSession.result;
  });
  beforeEach(async () => { await pg.beforeEach(); await db.beforeEach(); });
  afterEach(async () => {
    await Promise.all(clients.splice(0).map(client => client.dispose()));
    await db.afterEach();
    await pg.afterEach();
  });
  afterAll(async () => {
    // PgServices own their shared LISTEN sessions independently of PostGraphile.
    const services = new Set([...graphileCache.values()].flatMap(
      (entry): readonly { release?: () => unknown }[] => entry.pgl.getResolvedPreset().pgServices ?? []
    ));
    for (const service of services) await service.release?.();
    await teardown?.();
  });

  it('reconnects every client with 1012, and the handler keeps serving', async () => {
    // Three, because @dataplan/pg ends every other subscription of a topic and leaves the rest silent.
    const subscribers = [subscribe(), subscribe(), subscribe()];
    expect(await deliveredToAll(subscribers)).toBe(true);
    const handlers = [...graphileCache.values()];

    expect(await dropListener()).toBe(1);

    expect(await until(() => subscribers.every(s => s.connections === 2))).toBe(true);
    expect(await deliveredToAll(subscribers)).toBe(true);
    for (const subscriber of subscribers) {
      expect(subscriber.closes).toEqual([1012]);
      expect(subscriber.errors).toEqual([]);
      expect(subscriber.completed).toBe(false);
    }
    expect([...graphileCache.values()]).toEqual(handlers);
  });
});
