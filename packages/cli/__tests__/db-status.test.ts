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

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-status-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-status-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  schemas = [];
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '' } = JSON.parse(body || '{}');
      res.setHeader('content-type', 'application/json');
      if (/ProbeDatabase/.test(query)) {
        return res.end(JSON.stringify({ data: { databases: { nodes: [{ ...DATABASE, hash: 'h', suspendedAt: null, suspendedReason: null }] } } }));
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

describe('db status', () => {
  it('names a database whose row exists but whose schemas are gone as a phantom, and offers a re-provision', async () => {
    await signIn();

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
});
