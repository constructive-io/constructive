/**
 * A service that keeps changing while its handler builds, over real HTTP: a
 * new database's setup jobs flush it during every build of one request, and
 * the client gets a retryable 503 with `Retry-After`, not a 200 carrying a
 * masked error. The same request is served once the jobs have settled.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=service-changing.integration
 */

// Test-only hooks inside the real handler build and route resolution: what a
// setup job does to the service while a build or route lookup runs.
let mockDuringBuild: (() => Promise<void>) | undefined;
let mockDuringResolve: (() => Promise<void>) | undefined;

jest.mock('graphile-cache', () => {
  const actual = jest.requireActual('graphile-cache');
  return {
    ...actual,
    createGraphileInstance: async (...args: Parameters<typeof actual.createGraphileInstance>) => {
      await mockDuringBuild?.();
      return actual.createGraphileInstance(...args);
    }
  };
});

jest.mock('pg-cache', () => {
  const actual = jest.requireActual('pg-cache');
  const wrapped = new WeakSet<object>();
  return {
    ...actual,
    getPgPool: (...args: Parameters<typeof actual.getPgPool>) => {
      const pool = actual.getPgPool(...args);
      if (pool && !wrapped.has(pool)) {
        wrapped.add(pool);
        const origQuery = pool.query.bind(pool);
        pool.query = (async (...queryArgs: unknown[]) => {
          const text = typeof queryArgs[0] === 'string'
            ? queryArgs[0]
            : (queryArgs[0] as { text?: string } | undefined)?.text ?? '';
          const result = await (origQuery as (...a: unknown[]) => Promise<unknown>)(...queryArgs);
          if (mockDuringResolve && text.includes('resolve_route(')) {
            await mockDuringResolve();
          }
          return result;
        }) as typeof pool.query;
      }
      return pool;
    }
  };
});

import { flushService } from '@constructive-io/graphql-server';
import path from 'path';
import type { PgTestClient } from 'pgsql-test';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(120000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const shared = (...segments: string[]) => path.join(sharedSeedRoot, ...segments);
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const databaseId = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const schemas = ['simple-pets-public', 'simple-pets-pets-public'];
const api = {
  isPublic: false,
  metaSchemas: [
    'catalog_private',
    'routing_public',
    'apps_public',
    'metaschema_public',
    'metaschema_modules_public'
  ]
};

describe('a service that keeps changing while its handler builds', () => {
  let request: supertest.Agent;
  let pg: PgTestClient;
  let db: PgTestClient;
  let teardown: () => Promise<void>;

  const post = () =>
    request
      .post('/graphql')
      .set('X-Database-Id', databaseId)
      .set('X-Schemata', schemas.join(','))
      .send({ query: '{ __typename }' });

  const postHost = () =>
    request
      .post('/graphql')
      .set('Host', 'app.test.constructive.io')
      .send({ query: '{ __typename }' });

  beforeAll(async () => {
    ({ request, pg, db, teardown } = await getConnections(
      {
        schemas,
        authRole: 'anonymous',
        server: { useRouting: true, api }
      },
      [
        seed.pgpm(pgpmWorkspace),
        seed.sqlfile([
          shared('app-schemas', 'simple-pets', 'schema.sql'),
          shared('scoped', 'test-data.sql'),
          shared('app-schemas', 'simple-pets', 'test-data.sql')
        ])
      ]
    ));
  });

  beforeEach(async () => {
    await pg.beforeEach();
    await db.beforeEach();
  });

  afterEach(async () => {
    mockDuringBuild = undefined;
    mockDuringResolve = undefined;
    await db.afterEach();
    await pg.afterEach();
  });

  afterAll(async () => {
    await teardown();
  });

  it('asks the client to retry, and serves the request once the service has settled', async () => {
    let builds = 0;
    // The flush a `schema:update` notice from a setup job runs.
    mockDuringBuild = async () => {
      builds += 1;
      await flushService({ pg: pg.config, api }, databaseId);
    };

    const refused = await post();

    expect(builds).toBe(3);
    expect(refused.status).toBe(503);
    expect(refused.headers['retry-after']).toBe('2');
    expect(refused.body.errors).toHaveLength(1);
    expect(refused.body.errors[0].extensions.code).toBe('SCHEMA_BUILD_UNAVAILABLE');
    expect(refused.body.data).toBeUndefined();

    // The setup jobs are done: the retry is built once and served.
    mockDuringBuild = async () => {
      builds += 1;
    };
    const retry = await post();
    expect(builds).toBe(4);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual({ data: { __typename: 'Query' } });
  });

  it('answers a retryable 503 when the service keeps changing during API route resolution', async () => {
    await flushService({ pg: pg.config, api }, databaseId);
    let resolves = 0;
    mockDuringResolve = async () => {
      resolves += 1;
      await flushService({ pg: pg.config, api }, databaseId);
    };

    const refused = await postHost();

    expect(resolves).toBe(3);
    expect(refused.status).toBe(503);
    expect(refused.headers['retry-after']).toBe('2');
    expect(refused.body.errors).toHaveLength(1);
    expect(refused.body.errors[0].extensions.code).toBe('SCHEMA_BUILD_UNAVAILABLE');
    expect(refused.body.data).toBeUndefined();

    // Once flushes stop, the retry resolves and serves 200.
    mockDuringResolve = undefined;
    const retry = await postHost();
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual({ data: { __typename: 'Query' } });
  });

  it('answers a retryable 503 when re-resolving inside graphile keeps changing', async () => {
    await flushService({ pg: pg.config, api }, databaseId);
    // Initial createApiMiddleware resolves cleanly, then the handler build is flushed,
    // and every subsequent re-resolution inside graphile is flushed too.
    mockDuringBuild = async () => {
      mockDuringBuild = undefined;
      mockDuringResolve = async () => {
        await flushService({ pg: pg.config, api }, databaseId);
      };
      await flushService({ pg: pg.config, api }, databaseId);
    };

    const refused = await postHost();

    expect(refused.status).toBe(503);
    expect(refused.headers['retry-after']).toBe('2');
    expect(refused.body.errors).toHaveLength(1);
    expect(refused.body.errors[0].extensions.code).toBe('SCHEMA_BUILD_UNAVAILABLE');
    expect(refused.body.data).toBeUndefined();

    mockDuringResolve = undefined;
    const retry = await postHost();
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual({ data: { __typename: 'Query' } });
  });
});
