import path from 'path';
import { getPgPool, pgCache } from 'pg-cache';
import type { GetConnectionResult } from 'pgsql-test';
import { getConnections as getPgConnections } from 'pgsql-test';

import { createSuperTestAgent, createTestServer, seed } from '../src';
import { createServerLogin } from '../src/get-connections';
import type { ServerInfo } from '../src/types';

jest.setTimeout(60000);

const workspace = path.join(__dirname, '..', '..', '..');
const fixtureRoot = path.join(workspace, '__fixtures__', 'seed');
const pets = (file: string) => path.join(fixtureRoot, 'app-schemas', 'simple-pets', file);
const routes = path.join(fixtureRoot, 'scoped', 'test-data.sql');
const databaseId = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const host = 'app.test.constructive.io';
const query = '{ animals { nodes { name } } }';

describe.each([false, true])('GraphQL placement routing enabled=%s', (placementRouting) => {
  let served: GetConnectionResult;
  let target: GetConnectionResult | undefined;
  let servedLogin: Awaited<ReturnType<typeof createServerLogin>>;
  let targetLogin: Awaited<ReturnType<typeof createServerLogin>> | undefined;
  let server: ServerInfo;

  const graphql = () => createSuperTestAgent(server).post('/graphql').set('Host', host).send({ query });

  beforeAll(async () => {
    served = await getPgConnections({}, [
      seed.pgpm(workspace),
      seed.sqlfile([pets('schema.sql'), pets('test-data.sql'), routes])
    ]);
    if (placementRouting) {
      target = await getPgConnections({}, [
        seed.pgpm(workspace),
        seed.sqlfile([pets('schema.sql'), pets('test-data.sql')])
      ]);
      await target.pg.query(`UPDATE "simple-pets-pets-public".animals SET name = 'Placed Buddy' WHERE name = 'Buddy'`);
      await served.pg.query(`
        CREATE SCHEMA router_private;
        CREATE TABLE router_private.database_placements (
          database_id uuid PRIMARY KEY, host text NOT NULL, port integer NOT NULL, tls boolean NOT NULL,
          credential_secret_ref text NOT NULL, dbname text NOT NULL, generation bigint NOT NULL, status text NOT NULL
        );
        CREATE FUNCTION router_private.resolve_placement(target uuid)
          RETURNS SETOF router_private.database_placements LANGUAGE sql STABLE AS $$
            SELECT * FROM router_private.database_placements WHERE database_id = target
          $$;
      `);
      targetLogin = await createServerLogin(target.pg);
    }
    servedLogin = await createServerLogin(served.pg);
    server = await createTestServer({
      pg: { ...served.pg.config, ...servedLogin },
      routerPg: { placementRouting, ...(targetLogin && {
        resolvePlacementCredentials: (secretRef: string) => secretRef === 'target-login' ? targetLogin : servedLogin
      }) },
      api: { isPublic: true, metaSchemas: ['simple-pets-public'] }
    });
  });

  beforeEach(async () => {
    await served.db.beforeEach();
    await target?.db.beforeEach();
  });

  afterEach(async () => {
    await target?.db.afterEach();
    await served?.db.afterEach();
    // HTTP connections must see changes, so directory writes are committed.
    if (placementRouting) await served?.pg.query('TRUNCATE router_private.database_placements');
  });

  afterAll(async () => {
    try {
      await server?.stop();
      if (targetLogin) await target.pg.query(`DROP OWNED BY "${targetLogin.user}"; DROP ROLE "${targetLogin.user}"`);
      if (servedLogin) await served.pg.query(`DROP OWNED BY "${servedLogin.user}"; DROP ROLE "${servedLogin.user}"`);
    } finally {
      await served?.teardown();
    }
  });

  if (!placementRouting) {
    it('serves GraphQL without a placement directory', async () => {
      const response = await graphql();
      expect(response.status).toBe(200);
      expect(response.body.data.animals.nodes).toContainEqual({ name: 'Buddy' });
    });
    return;
  }

  const place = (generation: number, status = 'active', hostname = target.pg.config.host) =>
    served.pg.query(`
      INSERT INTO router_private.database_placements VALUES ($1, $2, $3, false, 'target-login', $4, $5, $6)
      ON CONFLICT (database_id) DO UPDATE SET host = excluded.host, generation = excluded.generation, status = excluded.status
    `, [databaseId, hostname, target.pg.config.port, target.pg.config.database, generation, status]);

  it('fails closed on missing and inactive placements, even after serving the host', async () => {
    const missing = await graphql();
    expect(missing.status).toBe(503);
    expect(missing.body.errors[0].extensions.code).toBe('PLACEMENT_NOT_FOUND');

    await place(1);
    const active = await graphql();
    expect(active.status).toBe(200);
    expect(active.body.data.animals.nodes).toContainEqual({ name: 'Placed Buddy' });

    await place(2, 'stale');
    const stale = await graphql();
    expect(stale.status).toBe(503);
    expect(stale.body.errors[0].extensions.code).toBe('PLACEMENT_INACTIVE');
  });

  it('switches generations and uses separate pools for the same dbname on two hosts', async () => {
    const firstHost = '127.0.0.1';
    const secondHost = 'localhost';
    await place(3, 'active', firstHost);
    const first = await graphql();
    expect(first.status).toBe(200);
    expect(first.body.data.animals.nodes).toContainEqual({ name: 'Placed Buddy' });
    const config = { ...target.pg.config, ...targetLogin, ssl: false };
    const firstPool = getPgPool({ ...config, host: firstHost });
    const firstQuery = jest.spyOn(firstPool, 'query');

    try {
      await place(4, 'active', secondHost);
      const second = await graphql();
      expect(second.status).toBe(200);
      expect(second.body).toEqual(first.body);
      const secondPool = getPgPool({ ...config, host: secondHost });
      expect(secondPool).not.toBe(firstPool);
      expect(firstQuery).not.toHaveBeenCalled();
      await pgCache.waitForDisposals();
      expect(firstPool.ended).toBe(true);
      expect(secondPool.totalCount).toBeGreaterThan(0);

      await place(3, 'active', firstHost);
      const stale = await graphql();
      expect(stale.status).toBe(503);
      expect(stale.body.errors[0].extensions.code).toBe('PLACEMENT_STALE');
    } finally {
      firstQuery.mockRestore();
    }
  });
});
