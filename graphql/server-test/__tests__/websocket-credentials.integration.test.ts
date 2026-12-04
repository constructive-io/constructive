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
const RECHECK_MS = 1000;
const shared = path.join(__dirname, '../../../__fixtures__/seed');
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const SUBSCRIPTION = 'subscription { onRlsNoteChanged { event rowId } }';

interface Stream { rows: string[]; errors: string[]; stop: () => void }

/**
 * A subscription's claims are fixed when it starts. The server checks an open
 * socket's credentials again every `server.websockets.credentialRecheckMs`
 * and closes it once they are no longer accepted.
 */
describe('WebSocket credentials that stop being accepted', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let server: ServerInfo;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  let token: string;
  const clients: Client[] = [];

  async function write(id: string, operation: string) {
    const response = await request.post('/graphql').set('Host', HOST)
      .set('Authorization', `Bearer ${token}`).send({
        query: `mutation($id: UUID!, $op: String!) { writeRlsNote(input: {noteId: $id, operation: $op}) { result } }`,
        variables: { id, op: operation }
      });
    expect(response.body.errors).toBeUndefined();
  }

  async function until(predicate: () => boolean, ms = 5000) {
    const deadline = Date.now() + ms;
    while (!predicate() && Date.now() < deadline) await pause(20);
    return predicate();
  }

  beforeAll(async () => {
    process.env.GRAPHQL_WS_CREDENTIAL_RECHECK_MS = String(RECHECK_MS);
    try {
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
    } finally {
      delete process.env.GRAPHQL_WS_CREDENTIAL_RECHECK_MS;
    }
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

  it('closes an open socket with 4403 once its session has expired', async () => {
    class Socket extends WebSocket {
      constructor(address: string, protocols: string[]) { super(address, protocols, { headers: { Host: HOST } }); }
    }
    const closes: number[] = [];
    const client = createClient({
      url: server.graphqlUrl.replace('http:', 'ws:'),
      webSocketImpl: Socket,
      connectionParams: { Authorization: `Bearer ${token}` },
      retryAttempts: 1,
      retryWait: () => pause(50),
      on: { closed: (event) => { closes.push((event as { code: number }).code); } }
    });
    clients.push(client);
    const stream: Stream = { rows: [], errors: [], stop: () => {} };
    stream.stop = client.subscribe({ query: SUBSCRIPTION }, {
      next: (result) => {
        const row = (result.data as { onRlsNoteChanged?: { rowId?: string } } | undefined)?.onRlsNoteChanged;
        if (row?.rowId) stream.rows.push(row.rowId);
      },
      error: (error) => {
        const errors = Array.isArray(error) ? error : [error];
        stream.errors.push(...errors.map((e: { message?: string; code?: number }) => e.message ?? `close ${e.code}`));
      },
      complete: () => {}
    });

    const probe = randomUUID();
    await write(probe, 'INSERT');
    for (let i = 0; i < 50 && !stream.rows.includes(probe); i++) {
      await write(probe, 'UPDATE');
      await until(() => stream.rows.includes(probe), 200);
    }
    expect(stream.rows).toContain(probe);

    // Accepted credentials survive the re-checks.
    await pause(RECHECK_MS * 1.5);
    expect(closes).toEqual([]);

    await pg.query(
      `UPDATE "simple-pets-auth-private".sessions SET expires_at = now() - interval '1 second' WHERE token = $1`,
      [token]
    );
    await pg.publish();
    expect(await until(() => closes.length > 0, RECHECK_MS * 4)).toBe(true);
    expect(closes[0]).toBe(4403);

    // The client retries once; its new subscription is refused like any other.
    expect(await until(() => stream.errors.length > 0)).toBe(true);
    expect(stream.errors.join(' ')).toMatch(/signed in/i);

    const afterExpiry = randomUUID();
    await pg.query(
      `INSERT INTO "simple-pets-public".rls_notes (id, owner_id, title) VALUES ($1, $2, 'written after expiry')`,
      [afterExpiry, ALICE]
    );
    await pg.publish();
    await pause(500);
    expect(stream.rows).not.toContain(afterExpiry);
    stream.stop();
  });
});
