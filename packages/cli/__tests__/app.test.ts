import { appEntry, derivePlaneEndpoints } from '@agentic-kit/db-tools';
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

type Seen = { host: string; bearer?: string; query: string };

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;
let server: http.Server;
let seen: Seen[];
let at: (plane: string) => string;

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  seen = [];
  // Each plane is a host of its own, as the backend serves them: the app of the database "shop" is auth-shop and api-shop.
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const host = String(req.headers.host).split(':')[0];
      seen.push({ host, bearer: req.headers.authorization?.replace(/^Bearer /, ''), query });
      res.setHeader('content-type', 'application/json');
      if (host === 'auth-shop.localhost' && query.includes('signOut')) return res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      if (host === 'auth-shop.localhost') {
        const ok = variables?.input?.password === 'app-pw';
        return res.end(JSON.stringify({ data: { signIn: { result: ok ? { userId: 'buyer-1', accessToken: 'app-token', accessTokenExpiresAt: '2030-01-01T00:00:00Z', mfaRequired: false } : null } } }));
      }
      res.end(JSON.stringify({ data: { tasks: { nodes: [] } } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '::', resolve));
  const port = (server.address() as AddressInfo).port;
  at = (plane) => `http://${plane}.localhost:${port}/graphql`;
  writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' } });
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

async function run(argv: string[], input?: string) {
  const stdout = sink();
  const stderr = sink();
  const stdin = new PassThrough();
  if (input !== undefined) stdin.end(input);
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin, stdout: stdout.stream, stderr: stderr.stream, env: process.env, cwd: project });
  const out = stdout.text();
  return { code, out, err: stderr.text(), json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

const addContext = async () => {
  await run(['context', 'add', at('api'), '--name', 'dev', ...['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, at(plane)])]);
  await run(['context', 'use', 'dev']);
  writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' } }, 'dev');
  openStore(stash).upsertContextApp('dev', appEntry('d0000000-0000-4000-8000-000000000001', 'shop', undefined, derivePlaneEndpoints(at('api'), 'shop')));
};

describe('the app of this directory', () => {
  it("signs in to the app's own auth plane, and api --plane app reads the app's API as that user, until app logout", async () => {
    await addContext();

    const login = await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    expect(login.code).toBe(0);
    expect(login.json.data).toMatchObject({ database: { name: 'shop' }, account: { userId: 'buyer-1', email: 'buyer@example.com' } });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined });
    expect(login.out).not.toContain('app-token');

    const read = await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);
    expect(read.code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: 'app-token' });

    expect((await run(['app', 'logout'])).json.data).toMatchObject({ signedOut: true });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: 'app-token' });
    const signedOut = await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: undefined });
    expect(signedOut.json.meta.warnings).toEqual([expect.stringMatching(/No one is signed in to the app shop/)]);
  });

  it('names the app user a change on the app plane is sent as once, in its plan', async () => {
    await addContext();
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const { code, out } = await run(['api', 'mutate', 'mutation { deleteTask(input: { id: "t1" }) { clientMutationId } }', '--plane', 'app', '--dry-run', '--format', 'text']);
    expect(code).toBe(0);
    expect(out).toMatch(/^ {2}Database shop \(d0000000\) at http:\/\/api-shop\.localhost:\d+\/graphql, as buyer@example\.com$/m);
  });

  it('keeps nothing when the app refuses the password, and names no app for a directory with no binding', async () => {
    await addContext();
    const refused = await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'wrong');
    expect(refused.code).toBe(4);
    expect(refused.json.error.code).toBe('invalid-credentials');
    expect(fs.existsSync(path.join(stash, '.constructive', 'cache', 'apps'))).toBe(false);

    fs.rmSync(path.join(project, '.constructive'), { recursive: true });
    const unbound = await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    expect(unbound.json.error.code).toBe('not-bound');
    expect(unbound.json.meta.next.map((step: { argv: string[] }) => step.argv[1])).toEqual(['db', 'db']);
  });
});
