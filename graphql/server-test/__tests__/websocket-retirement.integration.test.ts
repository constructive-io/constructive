import { randomUUID } from 'crypto';
import { graphileCache, waitForActiveDisposals } from 'graphile-cache';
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

interface Stream { rows: string[]; errors: unknown[]; completed: boolean; stop: () => void }

/**
 * Retiring a cached handler (a flush, an eviction, a replaced entry) must not
 * end its WebSocket subscriptions as if they had finished: graphql-ws clients
 * should reconnect and resubscribe against the handler that replaces it.
 */
describe('WebSocket subscriptions across a retired handler', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let server: ServerInfo;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  let token: string;
  const clients: Client[] = [];

  async function http(query: string, variables = {}) {
    const response = await request.post('/graphql').set('Host', HOST)
      .set('Authorization', `Bearer ${token}`).send({ query, variables });
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
    return response.body.data;
  }

  async function write(id: string, operation: string) {
    await http(`mutation($id: UUID!, $op: String!) {
      writeRlsNote(input: {noteId: $id, operation: $op}) { result }
    }`, { id, op: operation });
  }

  async function until(predicate: () => boolean, ms = 5000) {
    const deadline = Date.now() + ms;
    while (!predicate() && Date.now() < deadline) await pause(20);
    return predicate();
  }

  /** Update one of Alice's notes until the stream reports it. */
  async function delivered(stream: Stream) {
    const id = randomUUID();
    await write(id, 'INSERT');
    for (let i = 0; i < 50; i++) {
      await write(id, 'UPDATE');
      if (await until(() => stream.rows.includes(id), 200)) return true;
    }
    return false;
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

  it('closes the socket with 1012 so the client resubscribes to the new handler', async () => {
    class Socket extends WebSocket {
      constructor(address: string, protocols: string[]) { super(address, protocols, { headers: { Host: HOST } }); }
    }
    const closes: number[] = [];
    let connections = 0;
    const client = createClient({
      url: server.graphqlUrl.replace('http:', 'ws:'),
      webSocketImpl: Socket,
      connectionParams: { Authorization: `Bearer ${token}` },
      retryAttempts: 5,
      retryWait: () => pause(50),
      on: {
        connected: () => { connections++; },
        closed: (event) => { closes.push((event as { code: number }).code); }
      }
    });
    clients.push(client);
    const stream: Stream = { rows: [], errors: [], completed: false, stop: () => {} };
    stream.stop = client.subscribe({ query: SUBSCRIPTION }, {
      next: (result) => {
        const row = (result.data as { onRlsNoteChanged?: { rowId?: string } } | undefined)?.onRlsNoteChanged;
        if (row?.rowId) stream.rows.push(row.rowId);
      },
      error: (error) => { stream.errors.push(error); },
      complete: () => { stream.completed = true; }
    });
    expect(await delivered(stream)).toBe(true);
    expect(connections).toBe(1);

    // What a flush or an eviction does to the API's cached handler.
    for (const key of [...graphileCache.keys()]) graphileCache.delete(key);
    await waitForActiveDisposals();

    expect(await until(() => closes.length > 0)).toBe(true);
    expect(closes[0]).toBe(1012);
    expect(await until(() => connections === 2)).toBe(true);
    expect(await delivered(stream)).toBe(true);
    expect(stream.completed).toBe(false);
    expect(stream.errors).toEqual([]);
    stream.stop();
  });
});
