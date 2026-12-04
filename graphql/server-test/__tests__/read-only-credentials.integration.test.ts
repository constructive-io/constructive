/**
 * Read-only credentials
 *
 * A credential whose `access_level` is `read_only` (as `authenticate` reports
 * it) may read but not write, on every lane that runs database work for the
 * request: /graphql, POST /fn/:alias and the agentic router (/v1/*).
 *
 * The server applies request settings inside the transaction they govern, so
 * it has to set `transaction_read_only`. It used to set
 * `default_transaction_read_only`, which only affects transactions that start
 * later, so a read_only key could write.
 *
 * A full_access key of the same user does each write, so a refusal here comes
 * from the access level alone.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=read-only-credentials
 */

import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const shared = (...segments: string[]) => path.join(sharedSeedRoot, ...segments);
const local = (...segments: string[]) =>
  path.join(__dirname, '..', '__fixtures__', 'seed', ...segments);
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const schemas = ['simple-pets-public', 'simple-pets-pets-public'];
const metaSchemas = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];

const HOST = 'app.test.constructive.io';
const USER_ID = 'bbbbbbbb-0000-4000-8000-000000000002';
const THREAD_ID = 'eeeeeeee-0000-4000-8000-000000000001';
const READ_ONLY = { Authorization: 'Bearer read-only-key' };
const FULL_ACCESS = { Authorization: 'Bearer full-access-key' };

const CREATE_ANIMAL = `
  mutation CreateAnimal($input: CreateAnimalInput!) {
    createAnimal(input: $input) { animal { id name } }
  }
`;

let request: supertest.Agent;
let pg: PgTestClient;
let db: PgTestClient;
let teardown: () => Promise<void>;

beforeAll(async () => {
  ({ request, pg, db, teardown } = await getConnections(
    {
      schemas,
      authRole: 'anonymous',
      server: { useRouting: true, api: { isPublic: true, metaSchemas } }
    },
    [
      seed.pgpm(pgpmWorkspace),
      seed.sqlfile([
        shared('compute', 'setup.sql'),
        shared('app-schemas', 'simple-pets', 'schema.sql'),
        shared('scoped', 'test-data.sql'),
        shared('compute', 'test-data.sql'),
        shared('app-schemas', 'simple-pets', 'test-data.sql'),
        local('auth-cookie', 'schema.sql'),
        local('csrf-rest-routes', 'schema.sql'),
        local('read-only-credentials', 'schema.sql')
      ])
    ]
  ));
});

// The server writes through its own pool and commits, so these savepoints
// isolate only the test clients; the counts below read committed rows.
beforeEach(async () => {
  await pg.beforeEach();
  await db.beforeEach();
});

afterEach(async () => {
  await db.afterEach();
  await pg.afterEach();
});

afterAll(async () => {
  await teardown();
});

const graphql =(headers: Record<string, string>, query: string, variables?: Record<string, unknown>) =>
  request.post('/graphql').set('Host', HOST).set(headers).send({ query, variables });

const post = (url: string, headers: Record<string, string>, body: Record<string, unknown>) =>
  request.post(url).set('Host', HOST).set(headers).send(body);

const createAnimal = (headers: Record<string, string>, name: string) =>
  graphql(headers, CREATE_ANIMAL, { input: { animal: { name, species: 'Hamster' } } });

const count = async (sql: string, params: unknown[]): Promise<number> => {
  const { rows } = await pg.query(sql, params);
  return Number(rows[0].n);
};

const animals = (name: string) =>
  count('SELECT count(*) AS n FROM "simple-pets-pets-public".animals WHERE name = $1', [name]);
const invocations = () =>
  count('SELECT count(*) AS n FROM compute_public.function_invocations WHERE actor_id = $1', [USER_ID]);
const threads = () =>
  count('SELECT count(*) AS n FROM "simple-pets-agent-public".threads WHERE owner_id = $1', [USER_ID]);

describe('a read_only credential', () => {
  it('reads through /graphql', async () => {
    const res = await graphql(READ_ONLY, '{ animals { nodes { name } } }');

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.animals.nodes.length).toBeGreaterThan(0);
  });

  it('cannot write through /graphql', async () => {
    const res = await createAnimal(READ_ONLY, 'ReadOnlyHamster');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ createAnimal: null });
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0].extensions.code).toBe('FORBIDDEN');
    expect(await animals('ReadOnlyHamster')).toBe(0);
  });

  it('cannot invoke a function through POST /fn/:alias', async () => {
    const before = await invocations();

    const res = await post('/fn/resize', READ_ONLY, { width: 1 });

    expect(res.status).toBe(403);
    expect(await invocations()).toBe(before);
  });

  it('cannot create a thread through POST /v1/threads', async () => {
    const before = await threads();

    const res = await post('/v1/threads', READ_ONLY, { title: 'read only' });

    expect(res.status).toBe(403);
    expect(await threads()).toBe(before);
  });

  // Without a user turn nothing is written before the model replies, so only
  // the handler's own check keeps this from reaching inference.
  it('cannot post a message through POST /v1/threads/:thread_id/messages, even without a user turn', async () => {
    const res = await post(`/v1/threads/${THREAD_ID}/messages`, READ_ONLY, {
      messages: [{ role: 'assistant', content: 'no user turn' }]
    });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Forbidden' });
  });
});

describe('a full_access credential of the same user', () => {
  it('writes through /graphql', async () => {
    const res = await createAnimal(FULL_ACCESS, 'FullAccessHamster');

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.createAnimal.animal.name).toBe('FullAccessHamster');
    expect(await animals('FullAccessHamster')).toBe(1);
  });

  it('invokes a function through POST /fn/:alias', async () => {
    const before = await invocations();

    const res = await post('/fn/resize', FULL_ACCESS, { width: 1 });

    expect(res.status).toBe(202);
    expect(await invocations()).toBe(before + 1);
  });

  it('creates a thread through POST /v1/threads', async () => {
    const before = await threads();

    const res = await post('/v1/threads', FULL_ACCESS, { title: 'full access' });

    expect(res.status).toBe(201);
    expect(await threads()).toBe(before + 1);
  });
});
