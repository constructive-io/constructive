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

beforeEach(() => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' } });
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

function writeAppContext(environment = 'local', endpoint = `http://api-shop.localhost:3000/graphql`) {
  openStore(stash).createContext(`app_shop.${environment}`, {
    endpoint,
    targets: {
      app: { endpoint, kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: endpoint.replace('api-shop', 'auth-shop'), kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: endpoint.replace('api-shop', 'admin-shop'), kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: endpoint.replace('api-shop', 'storage-shop'), kind: 'graphql', tags: ['role:storage'] }
    } as never
  });
}

const exportedPath = (environment = 'local') => path.join(project, 'packages', 'app', '.constructive', 'endpoints', `${environment}.json`);

describe('context export', () => {
  it('exports the only stored app context of the bound database with no session', async () => {
    writeAppContext();

    const result = await run(['context', 'export']);

    expect(result.code).toBe(0);
    expect(result.json.data).toEqual({ environment: 'local', context: 'app_shop.local', file: 'packages/app/.constructive/endpoints/local.json' });
    const exported = JSON.parse(fs.readFileSync(exportedPath(), 'utf8'));
    expect(exported).toMatchObject({
      name: 'local',
      endpoint: 'http://api-shop.localhost:3000/graphql',
      metadata: { databaseName: 'shop' }
    });
    expect(exported).not.toHaveProperty('createdAt');
    expect(exported).not.toHaveProperty('updatedAt');
  });

  it('requires --env when several environments are stored, and exports the one it names', async () => {
    writeAppContext('local');
    writeAppContext('prod', 'https://api-shop.example.com/graphql');

    const several = await run(['context', 'export']);
    expect(several.code).toBe(2);
    expect(several.json.error.message).toBe('Pass --env with one of: local, prod.');

    const prod = await run(['context', 'export', '--env', 'prod']);
    expect(prod.code).toBe(0);
    expect(JSON.parse(fs.readFileSync(exportedPath('prod'), 'utf8')).endpoint).toBe('https://api-shop.example.com/graphql');
  });

  it('matches an upper-case --env to the lower-case name the store uses', async () => {
    writeAppContext('qa');

    const result = await run(['context', 'export', '--env', 'QA']);

    expect(result.code).toBe(0);
    expect(result.json.data).toEqual({ environment: 'qa', context: 'app_shop.qa', file: 'packages/app/.constructive/endpoints/qa.json' });
    expect(JSON.parse(fs.readFileSync(exportedPath('qa'), 'utf8')).name).toBe('qa');
  });

  it('names the stored environments when --env names a missing one', async () => {
    writeAppContext('local');

    const result = await run(['context', 'export', '--env', 'qa']);

    expect(result.code).toBe(2);
    expect(result.json.error.message).toBe('No app context is stored for shop in qa. Stored: local.');
  });

  it('names the environment when --env is passed and no context is stored', async () => {
    const result = await run(['context', 'export', '--env', 'local']);

    expect(result.code).toBe(2);
    expect(result.json.error.message).toBe('No app context is stored for shop in local. Stored: (none).');
  });

  it('says no app context is stored for a bound database with none', async () => {
    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toBe('No app context is stored for shop.');
    expect(result.json.error.hint).toBe('Bind the directory again with "constructive db use shop".');
  });

  it('uses the shared not-bound error when the directory names no database', async () => {
    writeAppContext();
    fs.rmSync(path.join(project, '.constructive'), { recursive: true, force: true });

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('not-bound');
    expect(result.json.error.message).toBe('This directory is not bound to a database, so it has no app.');
  });

  it('refuses to write through a link that leaves the project', async () => {
    writeAppContext();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-export-outside-'));
    fs.mkdirSync(path.join(project, 'packages'), { recursive: true });
    fs.symlinkSync(outside, path.join(project, 'packages', 'app'));

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.code).toBe('unsafe-path');
    expect(result.json.error.message).toContain('packages/app is a symbolic link');
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('fails with the store path when the stored context is invalid', async () => {
    writeAppContext();
    const file = path.join(stash, '.constructive', 'config', 'contexts', 'app_shop.local.json');
    fs.writeFileSync(file, JSON.stringify({ name: 'app_shop.local', endpoint: 'http://api-shop.localhost:3000/graphql', targets: { app: { endpoint: 'http://api-shop.localhost:3000/graphql' } } }));

    const result = await run(['context', 'export']);

    expect(result.code).toBe(1);
    expect(result.json.error.message).toContain(`The app context ${file} is not valid:`);
    expect(result.json.error.message).toContain('targets has no auth, admin, storage target');
  });
});
