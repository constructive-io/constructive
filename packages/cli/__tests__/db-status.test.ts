import { openStore, OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';
import { writeBinding } from '../test-utils/binding';
import { storeSignedIn } from '../test-utils/sessions';

const OWNER = 'b0000000-0000-4000-8000-000000000001';
const DATABASE = { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop', ownerId: OWNER };

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;
let server: http.Server;
let endpoint: string;
let schemas: Array<{ id: string; name: string }>;
/** The answer of the app endpoint to `{ __typename }`: a live schema unless a test says otherwise. */
let dataPlane: { status?: number; body?: unknown };

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-status-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-status-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  schemas = [];
  dataPlane = {};
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '' } = JSON.parse(body || '{}');
      res.setHeader('content-type', 'application/json');
      if (/query DatabaseQuery\b/.test(query)) {
        return res.end(JSON.stringify({ data: { databases: { nodes: [{ ...DATABASE, hash: 'h', suspendedAt: null, suspendedReason: null }] } } }));
      }
      if (/__typename/.test(query)) {
        res.statusCode = dataPlane.status ?? 200;
        return res.end(JSON.stringify(dataPlane.body ?? { data: { __typename: 'Query' } }));
      }
      if (/schemas/.test(query)) return res.end(JSON.stringify({ data: { schemas: { nodes: schemas } } }));
      return res.end(JSON.stringify({ data: {} }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
  writeBinding(project, { database: DATABASE, agent: 'helper' });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  process.env = savedEnv;
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
});

function sink() {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      text += chunk;
      done();
    }
  });
  return { stream, text: () => text };
}

async function run(argv: string[]) {
  const stdout = sink();
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin: new PassThrough(), stdout: stdout.stream, stderr: sink().stream, env: process.env, cwd: project });
  const out = stdout.text();
  return { code, out, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

async function signIn() {
  const planes = ['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, endpoint]);
  expect((await run(['context', 'add', endpoint, '--name', 'dev', ...planes])).code).toBe(0);
  await run(['context', 'use', 'dev']);
  writeBinding(project, { database: DATABASE, agent: 'helper' }, 'dev');
  storeSignedIn(openStore(stash), 'dev', { userId: OWNER });
}

async function runHuman(argv: string[]) {
  const stdout = sink();
  await createConstructiveCli().run(argv, { stdin: new PassThrough(), stdout: stdout.stream, stderr: sink().stream, env: process.env, cwd: project });
  return stdout.text();
}

/** Give the stored project entry's "dev" database the published endpoints the CLI reads. */
function bindEndpoints(endpoints: Array<{ name: string; url: string }>) {
  const file = JSON.parse(fs.readFileSync(path.join(project, '.constructive', 'project.json'), 'utf8')) as { id: string };
  const store = openStore(stash);
  const existing = store.getProject(file.id)!;
  const target = existing.apis.find((api) => api.network === 'dev') ?? existing.apis[0];
  store.upsertProject(file.id, {
    apis: existing.apis.map((api) =>
      api === target ? { ...api, endpoints: endpoints.map((one) => ({ ...one, kind: 'graphql' })) } : api
    )
  });
}

/** Give the stored project entry's "dev" database the app endpoint the CLI reads for its data-plane check. */
function bindAppEndpoint(url: string) {
  const file = JSON.parse(fs.readFileSync(path.join(project, '.constructive', 'project.json'), 'utf8')) as { id: string };
  const store = openStore(stash);
  const existing = store.getProject(file.id)!;
  const target = existing.apis.find((api) => api.network === 'dev') ?? existing.apis[0];
  store.upsertProject(file.id, {
    apis: existing.apis.map((api) =>
      api === target ? { ...api, endpoints: [{ name: 'app', kind: 'graphql', url }] } : api
    )
  });
}

describe('db status', () => {
  it('names a database whose row exists but whose schemas are gone as a phantom, and offers a re-provision', async () => {
    await signIn();

    const result = await run(['db', 'status']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ status: 'phantom', databaseId: DATABASE.id, name: 'shop' });
    expect(result.json.meta.next.map((step: { argv: string[] }) => step.argv.join(' '))).toContain('constructive db recreate <database_name>');
  });

  it('names a phantom from the app endpoint even while the platform still lists its app_public schema row', async () => {
    await signIn();
    schemas = [{ id: 'schema-1', name: 'app_public' }];
    bindAppEndpoint(endpoint);
    dataPlane = { status: 404, body: { errors: [{ message: 'HTTP 404: Not Found', extensions: { code: 'HTTP_ERROR' } }] } };

    const result = await run(['db', 'status']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ status: 'phantom', databaseId: DATABASE.id, name: 'shop' });
    expect(result.json.meta.next.map((step: { argv: string[] }) => step.argv.join(' '))).toContain('constructive db recreate <database_name>');
  });

  it('reports a database with its app_public schema as live', async () => {
    await signIn();
    schemas = [{ id: 'schema-1', name: 'app_public' }];

    const result = await run(['db', 'status']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ status: 'found', databaseId: DATABASE.id, name: 'shop' });
  });

  it('does not call a database live while one of its published hosts gives no answer, and names that host', async () => {
    await signIn();
    schemas = [{ id: 'schema-1', name: 'app_public' }];
    const silent = 'http://127.0.0.1:1/graphql';
    bindEndpoints([{ name: 'app', url: endpoint }, { name: 'auth', url: silent }]);

    const result = await run(['db', 'status']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({
      status: 'found',
      databaseId: DATABASE.id,
      unanswered: [{ name: 'auth', endpoint: silent, detail: expect.any(String) }]
    });
    const next = result.json.meta.next.map((step: { argv: string[] }) => step.argv.join(' '));
    expect(next).toContain('constructive db status');
    expect(next).not.toContain('constructive schema show');

    const human = await runHuman(['db', 'status']);
    expect(human).toContain('not live yet');
    expect(human).toContain(`auth at ${silent}`);
  });

  it('calls a database live once every published host answers', async () => {
    await signIn();
    schemas = [{ id: 'schema-1', name: 'app_public' }];
    bindEndpoints([{ name: 'app', url: endpoint }, { name: 'auth', url: endpoint }]);

    const result = await run(['db', 'status']);

    expect(result.json.data).toMatchObject({ status: 'found', databaseId: DATABASE.id });
    expect(result.json.data.unanswered).toBeUndefined();
    expect(await runHuman(['db', 'status'])).toMatch(/shop.*, live/);
  });

  it('reports a database live when its app endpoint serves a schema, even with no platform schema rows', async () => {
    await signIn();
    bindAppEndpoint(endpoint);

    const result = await run(['db', 'status']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ status: 'found', databaseId: DATABASE.id, name: 'shop' });
  });
});
