import path from 'path';
import { getPgPool } from 'pg-cache';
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
const host = 'app.test.constructive.io';
const query = '{ animals { nodes { name species } } }';

describe.each([
  { layout: 'the served database', split: false, shadowRead: false, routerSeed: 'matching' },
  { layout: 'a separate database', split: true, shadowRead: false, routerSeed: 'matching' },
  { layout: 'the served database with a matching shadow', split: true, shadowRead: true, routerSeed: 'matching' },
  { layout: 'the served database with a mismatching shadow', split: true, shadowRead: true, routerSeed: 'empty' },
  { layout: 'the served database with an erroring shadow', split: true, shadowRead: true, routerSeed: 'error' }
])('routing through $layout', ({ split, shadowRead, routerSeed }) => {
  let served: GetConnectionResult;
  let router: GetConnectionResult | undefined;
  let servedLogin: Awaited<ReturnType<typeof createServerLogin>>;
  let routerLogin: Awaited<ReturnType<typeof createServerLogin>> | undefined;
  let server: ServerInfo;

  beforeAll(async () => {
    served = await getPgConnections({}, [
      seed.pgpm(workspace),
      seed.sqlfile([pets('schema.sql'), pets('test-data.sql'), ...(!split || shadowRead ? [routes] : [])])
    ]);
    if (split) {
      router = await getPgConnections({}, [
        ...(routerSeed !== 'error' ? [seed.pgpm(workspace)] : []),
        ...(routerSeed === 'matching' ? [seed.sqlfile([routes])] : [])
      ]);
      if (shadowRead && routerSeed === 'matching') {
        // The fixture uses current_database(); a mirrored API names the served database.
        await router.pg.query('UPDATE catalog_private.apis SET dbname = $1 WHERE dbname = current_database()', [
          served.pg.config.database
        ]);
      }
      routerLogin = await createServerLogin(router.pg);
    }
    servedLogin = await createServerLogin(served.pg);
    server = await createTestServer({
      pg: { ...served.pg.config, ...servedLogin },
      ...(router && {
        routerPg: { database: router.pg.config.database, ...routerLogin, ...(shadowRead && { shadowRead }) }
      }),
      api: { isPublic: true, metaSchemas: ['simple-pets-public'] }
    });
  });

  beforeEach(async () => {
    await served.db.beforeEach();
    await router?.db.beforeEach();
  });

  afterEach(async () => {
    await router?.db.afterEach();
    await served?.db.afterEach();
  });

  afterAll(async () => {
    try {
      await server?.stop();
      if (routerLogin) await router.pg.query(`DROP OWNED BY "${routerLogin.user}"; DROP ROLE "${routerLogin.user}"`);
      if (servedLogin) await served.pg.query(`DROP OWNED BY "${servedLogin.user}"; DROP ROLE "${servedLogin.user}"`);
    } finally {
      await served?.teardown();
    }
  });

  if (shadowRead) {
    it('compares an uncached route without letting the router affect the response', async () => {
      const routerPool = getPgPool({ ...router.pg.config, ...routerLogin });
      const routerQuery = jest.spyOn(routerPool, 'query');
      const output = jest.spyOn(process.stdout, 'write');
      try {
        const request = createSuperTestAgent(server);
        const response = await request.post('/graphql').set('Host', host).send({ query });
        expect(response.status).toBe(200);
        expect(response.body.errors).toBeUndefined();
        expect(response.body.data.animals.nodes).toContainEqual({ name: 'Buddy', species: 'Dog' });

        let seen = 0;
        do {
          const queries = routerQuery.mock.results.slice(seen).map(({ value }) => value);
          seen += queries.length;
          await Promise.allSettled(queries);
          await new Promise<void>((resolve) => setImmediate(resolve));
        } while (routerQuery.mock.results.length > seen);

        expect(routerQuery).toHaveBeenCalledWith(expect.stringContaining('routing_planes()'));
        const warnings = output.mock.calls.map(([line]) => String(line))
          .filter((line) => line.includes('[routing-shadow-read]'));
        if (routerSeed === 'matching') {
          expect(routerQuery).toHaveBeenCalledWith(expect.stringContaining('resolve_route('), [host]);
          expect(warnings).toEqual([]);
        } else {
          expect(warnings).toHaveLength(1);
          expect(warnings[0]).toContain(host);
          expect(warnings[0]).toContain(routerSeed === 'error' ? 'error' : 'mismatch');
        }

        routerQuery.mockClear();
        const cached = await request.post('/graphql').set('Host', host).send({ query });
        expect(cached.body).toEqual(response.body);
        expect(routerQuery).not.toHaveBeenCalled();
      } finally {
        output.mockRestore();
        routerQuery.mockRestore();
      }
    });
  }

  it('boots, resolves a host and serves GraphQL data from the served database', async () => {
    expect(server.httpServer.listening).toBe(true);
    const request = createSuperTestAgent(server);
    const response = await request.post('/graphql').set('Host', host).send({ query });
    expect(response.status).toBe(200);
    expect(response.body.errors).toBeUndefined();
    expect(response.body.data.animals.nodes).toEqual(expect.arrayContaining([
      { name: 'Buddy', species: 'Dog' }
    ]));
  });

  it('does not serve an unknown host', async () => {
    const response = await createSuperTestAgent(server)
      .post('/graphql')
      .set('Host', 'unknown.test.constructive.io')
      .send({ query });
    expect(response.status).toBe(404);
  });
});
