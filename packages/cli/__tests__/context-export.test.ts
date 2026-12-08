import { derivePlaneEndpoints, projectApiEntry } from '@agentic-kit/db-tools';
import { openStore, OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';
import { readBinding, writeBinding } from '../test-utils/binding';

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

async function run(argv: string[], { json = true }: { json?: boolean } = {}) {
  const stdout = sink();
  const stderr = sink();
  const code = await createConstructiveCli().run(json ? jsonArgv(argv) : argv, {
    stdin: new PassThrough(),
    stdout: stdout.stream,
    stderr: stderr.stream,
    env: process.env,
    cwd: project
  });
  const out = stdout.text();
  return { code, out, err: stderr.text(), json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

/**
 * The accept rule of the app template's build cache, mirrored from sandbox-templates c8b5701f7
 * (`nextjs/app/endpoints-source.ts`, `readCache`) plus the binding match in `resolveBuildEndpoints`.
 */
function acceptsTemplateCache(file: unknown, binding: { databaseId: string; network: string }): boolean {
  if (!file || typeof file !== 'object' || Array.isArray(file)) return false;
  const cache = file as Record<string, unknown>;
  if (typeof cache.name !== 'string' || typeof cache.endpoint !== 'string') return false;
  if (!cache.targets || typeof cache.targets !== 'object' || Array.isArray(cache.targets)) return false;
  for (const name of ['app', 'auth', 'admin', 'storage']) {
    const target = (cache.targets as Record<string, unknown>)[name];
    if (!target || typeof target !== 'object') return false;
    if (typeof (target as Record<string, unknown>).endpoint !== 'string' || !(target as Record<string, unknown>).endpoint) return false;
  }
  const metadata = cache.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  const { databaseId, network } = metadata as Record<string, unknown>;
  if (typeof databaseId !== 'string' || typeof network !== 'string') return false;
  return databaseId === binding.databaseId && network === binding.network;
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
  const projectId = readBinding(project)?.id as string;
  const existing = store.getProject(projectId);
  const api = projectApiEntry(network, id, databaseName, derivePlaneEndpoints(API, databaseName));
  store.upsertProject(projectId, {
    name: existing?.name ?? databaseName,
    apis: [...(existing?.apis ?? []).filter((entry) => entry.network !== network), api],
    scope: existing?.scope ?? { userId: 'u1', network },
    createdAt: existing?.createdAt ?? Date.now()
  });
  return api;
}

/** Empty the project entry's apis, as a migration leaves an entry whose app was not found. */
function clearApis(store: ReturnType<typeof openStore>) {
  const projectId = readBinding(project)?.id as string;
  store.upsertProject(projectId, { apis: [] });
}

const outPath = () => path.join(project, 'packages', 'app', 'node_modules', '.cache', 'constructive', 'endpoints.json');

describe('context export', () => {
  it('exports the bound database app of the chosen network with no session', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'localnet', database: 'shop', context: { name: 'localnet', metadata: { databaseId: DATABASE_ID, network: 'localnet' } } });
    expect(result.json.data.context.targets.app.endpoint).toBe('http://api-shop.localhost:3000/graphql');
    expect(result.json.data.context).not.toHaveProperty('createdAt');
    expect(result.json.data.context).not.toHaveProperty('updatedAt');
  });

  it('ignores a legacy backend field and uses the chosen network', async () => {
    const store = writeNetwork('localnet', API);
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeApp(store, 'devnet');
    writeBinding(project, { backend: API, database: { id: DATABASE_ID, name: 'shop' } }, 'localnet');
    writeBinding(project, { backend: API, database: { id: DATABASE_ID, name: 'shop' } }, 'devnet');

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'devnet', database: 'shop' });
  });

  it('reads --network instead of the chosen context', async () => {
    const store = writeNetwork();
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeApp(store, 'devnet');
    store.setCurrentContext('localnet');
    writeBinding(project, { database: { id: DATABASE_ID, name: 'shop' } }, 'devnet');

    const result = await run(['context', 'export', '--network', 'devnet']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'devnet', database: 'shop', context: { name: 'devnet' } });
  });

  it('reads the network --context names over the chosen one', async () => {
    const store = writeNetwork();
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeApp(store, 'devnet');
    store.setCurrentContext('localnet');
    writeBinding(project, { database: { id: DATABASE_ID, name: 'shop' } }, 'devnet');

    const result = await run(['context', 'export', '--context', 'devnet']);

    expect(result.code).toBe(0);
    expect(result.json.data).toMatchObject({ network: 'devnet', database: 'shop', context: { name: 'devnet' } });
  });

  it('exports the database the project entry names, and no other', async () => {
    const store = writeNetwork();
    writeApp(store, 'localnet', 'shop', 'd0000000-0000-4000-8000-000000000002');

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data.context.metadata).toEqual({ databaseId: 'd0000000-0000-4000-8000-000000000002', network: 'localnet' });
  });

  it('writes the file with context export --out, the documented interface', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export', '--out', 'packages/app/node_modules/.cache/constructive/endpoints.json']);

    expect(result.code).toBe(0);
    expect(result.json.data.out).toBe('packages/app/node_modules/.cache/constructive/endpoints.json');
    expect(JSON.parse(fs.readFileSync(outPath(), 'utf8'))).toMatchObject({
      name: 'localnet',
      endpoint: 'http://api-shop.localhost:3000/graphql',
      metadata: { databaseId: DATABASE_ID, network: 'localnet' }
    });
  });

  it('writes the file and reports the path it wrote', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export-file', 'packages/app/node_modules/.cache/constructive/endpoints.json', '--yes']);

    expect(result.code).toBe(0);
    expect(result.json.data.out).toBe('packages/app/node_modules/.cache/constructive/endpoints.json');
    expect(JSON.parse(fs.readFileSync(outPath(), 'utf8'))).toMatchObject({
      name: 'localnet',
      endpoint: 'http://api-shop.localhost:3000/graphql'
    });
  });

  it('writes a cache file the template accepts, naming the database and the network', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export-file', 'packages/app/node_modules/.cache/constructive/endpoints.json', '--yes']);
    const written = JSON.parse(fs.readFileSync(outPath(), 'utf8'));

    expect(result.code).toBe(0);
    expect(written.metadata).toEqual({ databaseId: DATABASE_ID, network: 'localnet' });
    expect(acceptsTemplateCache(written, { databaseId: DATABASE_ID, network: 'localnet' })).toBe(true);
    expect(acceptsTemplateCache(written, { databaseId: 'd0000000-0000-4000-8000-000000000002', network: 'localnet' })).toBe(false);
    expect(acceptsTemplateCache(written, { databaseId: DATABASE_ID, network: 'devnet' })).toBe(false);
  });

  it('prints the same cache context on stdout', async () => {
    writeApp(writeNetwork());

    const result = await run(['context', 'export'], { json: false });
    const printed = JSON.parse(result.out);

    expect(result.code).toBe(0);
    expect(acceptsTemplateCache(printed, { databaseId: DATABASE_ID, network: 'localnet' })).toBe(true);
  });

  it('lists the endpoints of the network the command names, not the chosen one', async () => {
    const store = writeNetwork();
    writeNetwork('devnet', 'https://api.launchql.dev/graphql');
    writeApp(store, 'localnet');
    writeApp(store, 'devnet');
    store.setCurrentContext('localnet');
    writeBinding(project, { database: { id: DATABASE_ID, name: 'shop' } }, 'devnet');

    const result = await run(['endpoints', '--network', 'devnet', '--tag', 'role:data']);

    expect(result.code).toBe(0);
    expect(result.json.data.network).toBe('devnet');
    expect(result.json.data.endpoints).toEqual([
      { name: 'app', endpoint: 'https://api-shop.launchql.dev/graphql', kind: 'graphql', tags: ['role:data', 'sdk:app'] }
    ]);
  });

  it('refuses an invalid network name for endpoints, and no longer advertises --env', async () => {
    writeApp(writeNetwork());

    const invalid = await run(['endpoints', '--network', '../other']);
    const help = await run(['endpoints', '--help'], { json: false });

    expect(invalid.code).not.toBe(0);
    expect(invalid.json.error.message).toContain('is not a valid context name');
    expect(help.code).toBe(0);
    expect(help.out).toContain('--network');
    expect(help.out).not.toContain('--env');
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

  it('says the project entry has no database for the network', async () => {
    const store = writeNetwork();
    clearApis(store);

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toContain('has no database for the "localnet" network');
    expect(result.json.error.hint).toBe('Bind the directory again on this network (the person approves it).');
  });

  it('uses the shared not-bound error when the directory names no database', async () => {
    writeApp(writeNetwork());
    fs.rmSync(path.join(project, '.constructive'), { recursive: true, force: true });

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('not-bound');
    expect(result.json.error.message).toBe('This directory is not bound to a database yet (no project id in .constructive/project.json).');
  });

  it('refuses to write through a link that leaves the project', async () => {
    writeApp(writeNetwork());
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-outside-'));
    fs.mkdirSync(path.join(project, 'packages'), { recursive: true });
    fs.symlinkSync(outside, path.join(project, 'packages', 'app'));

    const result = await run(['context', 'export-file', 'packages/app/node_modules/.cache/constructive/endpoints.json', '--yes']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('unsafe-path');
    expect(result.json.error.message).toContain('packages/app is a symbolic link');
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('fails not-bound when the project entry has no usable endpoints, and offers a re-provision', async () => {
    const store = writeNetwork();
    const projectId = readBinding(project)?.id as string;
    const existing = store.getProject(projectId)!;
    store.upsertProject(projectId, {
      apis: [{ network: 'localnet', app: DATABASE_ID, name: 'shop', endpoints: [] }],
      scope: existing.scope,
      createdAt: existing.createdAt
    });

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('not-bound');
    expect(result.json.error.message).toContain('has no usable endpoints on the "localnet" network');
    expect(result.json.error.hint).toContain('re-provision');
  });
});
