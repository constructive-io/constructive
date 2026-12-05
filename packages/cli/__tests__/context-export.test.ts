import { appEntry, derivePlaneEndpoints } from '@agentic-kit/db-tools';
import { openStore, OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';
import { writeBinding } from '../test-utils/binding';

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;

const DATABASE_ID = 'd0000000-0000-4000-8000-000000000001';
const API = 'http://api.localhost:3000/graphql';

beforeEach(() => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  writeBinding(project, { database: { id: DATABASE_ID, name: 'shop' } });
});

afterEach(() => {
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
  const stderr = sink();
  const code = await createConstructiveCli().run(jsonArgv(argv), {
    stdin: new PassThrough(),
    stdout: stdout.stream,
    stderr: stderr.stream,
    env: process.env,
    cwd: project
  });
  const out = stdout.text();
  return { code, out, err: stderr.text(), json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

function writeNetwork(name = 'localnet', endpoint = API) {
  const store = openStore(stash);
  store.createContext(name, {
    endpoint,
    targets: {
      api: { endpoint, kind: 'graphql', tags: ['role:control'] },
      auth: { endpoint: endpoint.replace('api.', 'auth.'), kind: 'graphql', tags: ['role:auth'] },
      modules: { endpoint: endpoint.replace('api.', 'modules.'), kind: 'graphql', tags: ['role:modules'] },
      agent: { endpoint: endpoint.replace('api.', 'agent.'), kind: 'graphql', tags: ['role:agent'] },
      compute: { endpoint: endpoint.replace('api.', 'compute.'), kind: 'graphql', tags: ['role:compute'] }
    }
  });
  store.setCurrentContext(name);
  return store;
}

function writeApp(store: ReturnType<typeof openStore>, network = 'localnet', databaseName = 'shop', id = DATABASE_ID) {
  const app = appEntry(id, databaseName, 'u1', derivePlaneEndpoints(API, databaseName));
  store.upsertContextApp(network, app);
  return app;
}

const outPath = () => path.join(project, 'packages', 'app', '.next', 'cache', 'constructive', 'endpoints.json');

describe('context export', () => {
  it('exports the bound database app of the chosen network with no session', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'localnet', database: 'shop', context: { name: 'localnet', metadata: { databaseName: 'shop' } } });
    expect(result.json.data.context.targets.app.endpoint).toBe('http://api-shop.localhost:3000/graphql');
    expect(result.json.data.context).not.toHaveProperty('createdAt');
    expect(result.json.data.context).not.toHaveProperty('updatedAt');
  });

  it('reads the context of the bound backend over the chosen one', async () => {
    const store = writeNetwork('localnet', API);
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeBinding(project, { backend: API, database: { id: DATABASE_ID, name: 'shop' } });

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'localnet', database: 'shop' });
  });

  it('reads --network instead of the chosen context', async () => {
    const store = writeNetwork();
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeApp(store, 'devnet');

    const result = await run(['context', 'export', '--network', 'devnet']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'devnet', database: 'shop', context: { name: 'devnet' } });
  });

  it('writes --out and reports the path it wrote', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export', '--out', 'packages/app/.next/cache/constructive/endpoints.json']);

    expect(result.code).toBe(0);
    expect(result.json.data.out).toBe('packages/app/.next/cache/constructive/endpoints.json');
    expect(JSON.parse(fs.readFileSync(outPath(), 'utf8'))).toMatchObject({
      name: 'localnet',
      endpoint: 'http://api-shop.localhost:3000/graphql'
    });
  });

  it('asks to choose a context when none is chosen', async () => {
    const store = writeNetwork();
    writeApp(store);
    store.saveSettings({});

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toBe('No backend context is chosen, so there is no network to export the app from.');
  });

  it('says no network context is stored for --network', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export', '--network', 'missing']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toBe('No network context named missing is stored.');
  });

  it('says no app is stored for a bound database with none', async () => {
    writeNetwork();

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toBe('No app is stored for shop in the localnet network context.');
    expect(result.json.error.hint).toBe('Bind the directory again with "constructive db use shop".');
  });

  it('uses the shared not-bound error when the directory names no database', async () => {
    writeApp(writeNetwork());
    fs.rmSync(path.join(project, '.constructive'), { recursive: true, force: true });

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('not-bound');
    expect(result.json.error.message).toBe('This directory is not bound to a database, so it has no app.');
  });

  it('refuses to write through a link that leaves the project', async () => {
    writeApp(writeNetwork());
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-outside-'));
    fs.mkdirSync(path.join(project, 'packages'), { recursive: true });
    fs.symlinkSync(outside, path.join(project, 'packages', 'app'));

    const result = await run(['context', 'export', '--out', 'packages/app/.next/cache/constructive/endpoints.json']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('unsafe-path');
    expect(result.json.error.message).toContain('packages/app is a symbolic link');
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('fails with the context path when the stored app entry is invalid', async () => {
    writeNetwork();
    const file = path.join(stash, '.constructive', 'config', 'contexts', 'localnet.json');
    const context = JSON.parse(fs.readFileSync(file, 'utf8'));
    context.apps = [{ id: DATABASE_ID, name: 'shop' }];
    fs.writeFileSync(file, JSON.stringify(context));

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toContain(`The app entry in ${file} is not valid:`);
    expect(result.json.error.message).toContain('endpoints is not a non-empty list');
  });
});
