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

type Seen = { host: string; bearer?: string; query: string; input?: Record<string, unknown> };

const NOTES = [{ id: 'n1', body: 'Buy milk', done: false }, { id: 'n2', body: 'Call back', done: true }];
// How many notes the app API counts, when it counts more than NOTES holds.
let noteCount: number | undefined;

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
  noteCount = undefined;
  // Each plane is a host of its own, as the backend serves them: the app of the database "shop" is auth-shop and api-shop.
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const host = String(req.headers.host).split(':')[0];
      seen.push({ host, bearer: req.headers.authorization?.replace(/^Bearer /, ''), query });
      res.setHeader('content-type', 'application/json');
      // The liveness probe of the app endpoint, which every bound app answers.
      if (/^\s*\{\s*__typename\s*\}\s*$/.test(query)) return res.end(JSON.stringify({ data: { __typename: 'Query' } }));
      // Both planes have currentUser, and refuse a field User does not have as the backend does.
      if (/\bidd\b/.test(query)) return res.end(JSON.stringify({ errors: [{ message: 'Cannot query field "idd" on type "User". Did you mean "id"?', locations: [{ line: 1, column: 17 }] }] }));
      // The platform rejects the stored key of the person.
      if (query.includes('currentUser')) return res.end(JSON.stringify({ data: { currentUser: null } }));
      if (host === 'auth-shop.localhost' && query.includes('signOut')) return res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      // Both auth planes take a sign-up and resend a confirmation email, and refuse the sign-in of an address not confirmed yet.
      if (host.startsWith('auth') && query.includes('signUp')) return res.end(JSON.stringify({ data: { signUp: { clientMutationId: null } } }));
      if (host.startsWith('auth') && query.includes('sendVerificationEmail')) {
        return res.end(JSON.stringify({ data: { sendVerificationEmail: { result: variables?.input?.email !== 'confirmed@example.com' } } }));
      }
      if (host.startsWith('auth') && query.includes('verifyEmail')) {
        seen.at(-1).input = variables?.input;
        return res.end(JSON.stringify({ data: { verifyEmail: { result: variables?.input?.password === 'second-pw' } } }));
      }
      if (host.startsWith('auth') && variables?.input?.email === 'new@example.com') {
        return res.end(JSON.stringify({ data: { signIn: null }, errors: [{ message: 'EMAIL_NOT_VERIFIED', path: ['signIn'], extensions: { code: 'EMAIL_NOT_VERIFIED', class: 'public' } }] }));
      }
      if (host === 'auth-shop.localhost') {
        const ok = variables?.input?.password === 'app-pw';
        return res.end(JSON.stringify({ data: { signIn: { result: ok ? { userId: 'buyer-1', accessToken: 'app-token', accessTokenExpiresAt: '2030-01-01T00:00:00Z', mfaRequired: false } : null } } }));
      }
      // The api plane has none of the app's tables, and refuses a document that names one as the backend does.
      const unknown = /\b(notes|createNote|bogus)\b/.exec(query)?.[1];
      const root = unknown === 'createNote' ? 'Mutation' : 'Query';
      if (host === 'api.localhost' && unknown) return res.end(JSON.stringify({ errors: [{ message: `Cannot query field "${unknown}" on type "${root}".`, locations: [{ line: 1, column: 3 }] }] }));
      if (host === 'api-shop.localhost' && query.includes('__schema')) {
        return res.end(JSON.stringify({ data: { __schema: { queryType: { fields: [{ name: 'notes' }, { name: 'currentUser' }] }, mutationType: { fields: [{ name: 'createNote' }] } } } }));
      }
      if (host === 'api-shop.localhost' && query.includes('_meta')) {
        const field = (name: string, extra = {}) => ({ name, columnName: name, type: { gqlType: name === 'id' ? 'UUID' : 'String', isArray: false }, ...extra });
        const notes = {
          name: 'Note',
          tableName: 'notes',
          query: { all: 'notes', one: 'note', create: 'createNote', update: 'updateNote', delete: 'deleteNote' },
          inflection: { tableType: 'Note' },
          fields: [field('id', { isPrimaryKey: true }), field('body'), field('done', { type: { gqlType: 'Boolean', isArray: false } })]
        };
        return res.end(JSON.stringify({ data: { _meta: { tables: [notes] } } }));
      }
      // The rows of notes the app user sees, as the app API reads a connection.
      if (host === 'api-shop.localhost' && /\bnotes\(/.test(query)) {
        const body = variables?.where?.body?.equalTo;
        const found = NOTES.filter((note) => body === undefined || note.body === body);
        return res.end(JSON.stringify({ data: { notes: { totalCount: noteCount ?? found.length, nodes: found.slice(0, variables?.first) } } }));
      }
      if (host === 'api.localhost' && query.includes('ProbeDatabase')) {
        return res.end(JSON.stringify({ data: { databases: { nodes: [{ id: 'd0000000-0000-4000-8000-000000000001', name: 'shop', ownerId: 'u1', hash: 'h', suspendedAt: null, suspendedReason: null }] } } }));
      }
      if (host === 'api.localhost' && query.includes('schemas')) return res.end(JSON.stringify({ data: { schemas: { nodes: [{ id: 'schema-1', name: 'app_public' }] } } }));
      // The row rules of notes refuse this user, with the answer the backend gives.
      const refused = /\b(createNote|note)\(/.exec(query)?.[1];
      if (host === 'api-shop.localhost' && refused) {
        return res.end(JSON.stringify({ data: { [refused]: null }, errors: [{ message: 'You do not have permission to do that.', path: [refused], extensions: { code: 'FORBIDDEN', class: 'public', httpStatus: 200 } }] }));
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
};

describe('the app of this directory', () => {
  it("signs in to the app's own auth plane, and api --plane app reads the app's API as that user; after app logout a document goes with no sign-in, and one the app refuses answers as records list does", async () => {
    await addContext();

    const login = await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    expect(login.code).toBe(0);
    expect(login.json.data).toMatchObject({ database: { name: 'shop' }, account: { userId: 'buyer-1', email: 'buyer@example.com' } });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined });
    expect(login.out).not.toContain('app-token');
    expect(login.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1, 3))).toEqual([['records', 'add'], ['records', 'list']]);

    const read = await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);
    expect(read.code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: 'app-token' });

    expect((await run(['app', 'logout'])).json.data).toMatchObject({ signedOut: true });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: 'app-token' });
    const signedOut = await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);
    expect(signedOut.code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: undefined });
    expect(signedOut.json.meta.warnings).toEqual([expect.stringMatching(/No one is signed in to the app shop/)]);

    storeSignedIn(openStore(stash));
    const refused = await run(['api', 'query', '{ note(id: "n1") { id } }', '--plane', 'app']);
    const records = await run(['records', 'list', 'notes']);
    expect(refused.code).toBe(4);
    expect(refused.json.error).toMatchObject({ code: 'app-signed-out', hint: records.json.error.hint, userActionRequired: true });
    expect(refused.json.meta.next).toEqual(records.json.meta.next);
    expect(JSON.stringify(refused.json)).not.toMatch(/the user signed in to the app/);
  });

  it('gives the database of app login and app logout by its id and name only', async () => {
    await addContext();
    const database = { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' };
    expect((await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw')).json.data.database).toEqual(database);
    expect((await run(['app', 'logout'])).json.data.database).toEqual(database);
  });

  it('names in status the app user signed in to the app of this directory, with the app logout step, until app logout', async () => {
    await addContext();
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const signedIn = await run(['status']);
    expect(signedIn.json.data.app).toEqual({ database: { id: expect.any(String), name: 'shop' }, user: { userId: 'buyer-1', email: 'buyer@example.com', expiresAt: '2030-01-01T00:00:00Z' } });
    expect(signedIn.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).join(' '))).toContain('app logout');
    expect((await run(['status', '--format', 'text'])).out).toMatch(/^app user +buyer@example\.com, on the app of shop until 2030-01-01$/m);

    await run(['app', 'logout']);
    const signedOut = await run(['status']);
    expect(signedOut.json.data.app).toMatchObject({ database: { name: 'shop' }, user: null });
    expect(signedOut.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).join(' '))).not.toContain('app logout');
  });

  it('names the app user a change on the app plane is sent as once, in its plan', async () => {
    await addContext();
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const { code, out } = await run(['api', 'mutate', 'mutation { deleteTask(input: { id: "t1" }) { clientMutationId } }', '--plane', 'app', '--dry-run', '--format', 'text']);
    expect(code).toBe(0);
    expect(out).toMatch(/^ {2}Database shop \(d0000000\) at http:\/\/api-shop\.localhost:\d+\/graphql, as buyer@example\.com$/m);
  });

  it('plans a change on the app plane, which sends the app sign-in, even when the platform rejects the stored key', async () => {
    await addContext();
    storeSignedIn(openStore(stash), 'dev');
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const mutation = 'mutation { deleteTask(input: { id: "t1" }) { clientMutationId } }';
    const app = await run(['api', 'mutate', mutation, '--plane', 'app', '--dry-run']);
    expect(app.json.error?.code).toBeUndefined();
    expect(app.code).toBe(0);
    const platform = await run(['api', 'mutate', mutation, '--dry-run']);
    expect(platform.code).toBe(4);
    expect(platform.json.error.code).toBe('signed-out');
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

describe('the other planes of the app of this directory', () => {
  it.each([['app-auth', 'auth-shop'], ['app-admin', 'admin-shop'], ['app-usage', 'usage-shop'], ['app-storage', 'storage-shop']])(
    'sends --plane %s to the %s host of the app, with the app sign-in and never the platform credential',
    async (plane, host) => {
      await addContext();
      storeSignedIn(openStore(stash), 'dev');
      await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
      const { code } = await run(['api', 'query', '{ currentUser { id } }', '--plane', plane]);
      expect(code).toBe(0);
      expect(seen.at(-1)).toMatchObject({ host: `${host}.localhost`, bearer: 'app-token' });
    }
  );

  it('names the database of a change on a plane of the app in its plan by its id and name only', async () => {
    await addContext();
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const { json } = await run(['api', 'mutate', 'mutation { updateAppMembership(input: {}) { clientMutationId } }', '--plane', 'app-admin', '--dry-run']);
    expect(json.data.plan.target).toEqual({
      kind: 'database',
      database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' },
      apiEndpoint: at('admin-shop'),
      account: { userId: 'buyer-1', email: 'buyer@example.com' }
    });
  });

  it("sends to the app's auth plane with no credential when no one is signed in to the app, as an app user signs up", async () => {
    await addContext();
    const read = await run(['api', 'query', '{ currentUser { id } }', '--plane', 'app-auth']);
    expect(read.code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined });
    expect(read.json.meta.warnings).toEqual([expect.stringMatching(/No one is signed in to the app shop/)]);

    const document = 'mutation ($input: SignUpInput!) { signUp(input: $input) { clientMutationId } }';
    const planned = await run(['api', 'mutate', document, '--variables', '-', '--plane', 'app-auth', '--dry-run'], '{"input":{"email":"new@example.com","password":"not-shown"}}');
    expect(planned.json.data.plan.target).toEqual({ kind: 'no-credential', endpoint: at('auth-shop') });
    expect(planned.out).not.toContain('not-shown');
  });
});

describe('a document for the app of this directory, sent to the api plane', () => {
  it.each([
    [['api', 'query', '{ notes { nodes { id } } }']],
    [['api', 'mutate', 'mutation { createNote(input: { note: { body: "x" } }) { clientMutationId } }', '--yes']]
  ])('%j says its root field is on the app, and the first step sends it there, as a new plan for a change', async (argv) => {
    await addContext();
    const { code, json } = await run(argv);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('Cannot query field'), hint: expect.stringMatching(/app.*--plane app/) });
    const words = json.meta.next[0].argv.slice(1).filter((word: string) => word !== '--json');
    expect(words).toEqual([...argv.filter((word) => word !== '--yes'), '--plane', 'app']);

    await run(words);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost' });
  });

  it.each([
    ['the app has no such root field either', '{ bogus }'],
    ['the api plane has the root field and refuses a field inside it, as the app would', '{ currentUser { idd } }']
  ])('keeps the error as the api plane gave it when %s', async (_case, document) => {
    await addContext();
    const { json } = await run(['api', 'query', document]);
    expect(json.error.message).toContain('Cannot query field');
    expect(json.error.hint).not.toContain('--plane app');
    expect(JSON.stringify(json.meta?.next ?? [])).not.toContain('--plane');
  });
});

describe('a document the row rules of the app refuse', () => {
  it.each([
    [['api', 'mutate', 'mutation { createNote(input: { note: { body: "x" } }) { clientMutationId } }', '--plane', 'app', '--yes']],
    [['api', 'query', '{ note(id: "n1") { id } }', '--plane', 'app']]
  ])('%j: the step reads the rules of the table that refused it, not the platform account', async (argv) => {
    await addContext();
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const { json } = await run(argv);
    expect(json.error.code).toBe('permission-denied');
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).filter((word) => word !== '--json'))).toEqual([['access', 'explain', 'notes']]);
  });
});

describe('records list', () => {
  const list = async (argv: string[]) => {
    await addContext();
    storeSignedIn(openStore(stash));
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    return run(['records', 'list', 'notes', ...argv]);
  };

  it('gives the rows the app user reads as its data, in text a header of the column names over one tab-separated line per row, and --fields picks columns of each row', async () => {
    const { code, json } = await list([]);
    expect(code).toBe(0);
    expect(json.data).toEqual(NOTES);
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: 'app-token' });

    expect((await run(['records', 'list', 'notes', '--format', 'text'])).out).toBe('id\tbody\tdone\nn1\tBuy milk\tfalse\nn2\tCall back\ttrue\n');
    expect((await run(['records', 'list', 'notes', '--fields', 'body', '--format', 'text'])).out).toBe('body\nBuy milk\nCall back\n');
  });

  it('warns when the limit left rows out, with the step that reads them all', async () => {
    const { json } = await list(['--limit', '1']);
    expect(json.data).toEqual([NOTES[0]]);
    expect(json.meta.warnings).toEqual([expect.stringMatching(/^Showing 1 of 2 rows of notes\./)]);
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).filter((word) => word !== '--json'))).toEqual([['records', 'list', 'notes', '--limit', '2']]);
  });

  it('names only --where when more rows match than one read gives, and no step that reads them all', async () => {
    noteCount = 600;
    const { json } = await list(['--limit', '2']);
    expect(json.meta.warnings).toEqual(['Showing 2 of 600 rows of notes. Narrow the read with --where: one read gives at most 500 rows.']);
    expect(json.meta.next ?? []).toEqual([]);
  });

  it('writes nothing to a pipe when no row matches, and says so on stderr', async () => {
    const { code, out, err } = await list(['--where', '{"body":"Nothing"}', '--format', 'text']);
    expect(code).toBe(0);
    expect(out).toBe('');
    expect(err).toMatch(/No row of notes that the user signed in to the app can see matches\./);
  });

  it('adds a user to the app with app signup, at the auth plane of the app, with the password from stdin and nothing stored; its next step signs in as that user', async () => {
    await addContext();
    const signup = await run(['app', 'signup', '--email', 'second@example.com', '--password-stdin'], 'second-pw');
    expect(signup.code).toBe(0);
    expect(signup.json.data).toMatchObject({ email: 'second@example.com', confirmation: 'sent', database: { name: 'shop' } });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined, query: expect.stringContaining('signUp') });
    expect(signup.out).not.toContain('second-pw');
    expect(signup.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).join(' '))).toEqual([
      expect.stringMatching(/^app login --email second@example\.com --password-stdin/),
      expect.stringMatching(/^app signup --email second@example\.com --resend/)
    ]);
    expect((await run(['status'])).json.data.app).toMatchObject({ user: null });

    const noPassword = await run(['app', 'signup', '--email', 'second@example.com']);
    expect(noPassword.code).toBe(2);
    expect(noPassword.json.error).toMatchObject({ code: 'missing-input', details: { flag: '--password-stdin' } });
  });

  it('confirms the address with the link of the email and the password from stdin, with no browser; a wrong password or a value that is no link changes nothing and says so', async () => {
    await addContext();
    const emailId = '0f0e0d0c-0000-4000-8000-000000000001';
    const link = `http://app.localhost/verify-email?email_id=${emailId}&verification_token=tok-1&type=sign_up`;
    const confirmed = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], `${link}\nsecond-pw`);
    expect(confirmed.code).toBe(0);
    expect(confirmed.json.data).toMatchObject({ email: 'second@example.com', confirmation: 'confirmed' });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined, input: { emailId, token: 'tok-1', password: 'second-pw' } });
    expect(confirmed.out).not.toContain('second-pw');
    expect(confirmed.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).join(' '))).toEqual([expect.stringMatching(/^app login --email second@example\.com --password-stdin/)]);

    const wrong = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], `${link}\nother-pw`);
    expect(wrong.code).toBe(1);
    expect(wrong.json.error).toMatchObject({ code: 'confirmation-refused' });
    expect(wrong.json.meta.next[0].argv.slice(1, 6)).toEqual(['app', 'signup', '--email', 'second@example.com', '--resend']);

    const before = seen.length;
    const noLink = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], 'tok-1\nsecond-pw');
    expect(noLink.code).toBe(2);
    expect(noLink.json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--confirm' } });
    const oneLine = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], link);
    expect(oneLine.code).toBe(2);
    expect(oneLine.json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--confirm' } });
    expect(oneLine.out + oneLine.err).not.toContain('tok-1');
    const unpiped = await run(['app', 'signup', '--email', 'second@example.com', '--confirm']);
    expect(unpiped.code).toBe(2);
    expect(unpiped.json.error).toMatchObject({ code: 'missing-input' });
    const both = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--resend']);
    expect(both.code).toBe(2);
    expect(seen.filter((call, i) => i >= before && /verifyEmail|sendVerificationEmail/.test(call.query))).toEqual([]);
  });

  it('says of a sign-in refused for an address not confirmed yet where the link is, and gives the step that sends it again; --resend reads no password', async () => {
    await addContext();
    const refused = await run(['app', 'login', '--email', 'new@example.com', '--password-stdin'], 'pw');
    expect(refused.code).toBe(1);
    expect(refused.json.error).toMatchObject({ code: 'sign-in-refused', userActionRequired: true, details: { serverCode: 'EMAIL_NOT_VERIFIED' } });
    expect(refused.json.error.hint).toMatch(/confirmation email.*constructive app signup --email <email> --resend/);
    expect(refused.json.error.hint).not.toMatch(/ask an administrator/);
    expect(refused.json.meta.next[0].argv.slice(1, 6)).toEqual(['app', 'signup', '--email', 'new@example.com', '--resend']);

    const resent = await run(['app', 'signup', '--email', 'new@example.com', '--resend']);
    expect(resent.code).toBe(0);
    expect(resent.json.data).toMatchObject({ confirmation: 'sent' });
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', query: expect.stringContaining('sendVerificationEmail') });
    const none = await run(['app', 'signup', '--email', 'confirmed@example.com', '--resend', '--format', 'text']);
    expect(none.code).toBe(0);
    expect(none.out + none.err).toMatch(/sent no confirmation email to confirmed@example\.com/);
  });

  it('tells a run with no app sign-in that the account that created the database is an app user, and how to add another', async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    const { json } = await run(['records', 'list', 'notes']);
    expect(json.error).toMatchObject({ code: 'app-signed-out', hint: expect.stringMatching(/your own email and password, for a database you created/) });
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1, 3))).toEqual([['app', 'login'], ['app', 'signup']]);
  });
});

describe('signup', () => {
  it('asks the auth plane of the backend --api-endpoint names for an account, stores nothing, and gives the login step to that backend', async () => {
    const before = await run(['status']);
    expect(before.json.data.backend).toBeNull();
    expect(before.json.meta.next[0].argv.slice(1, 4)).toEqual(['login', '--api-endpoint', '<url>']);

    const signup = await run(['signup', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(signup.code).toBe(0);
    expect(signup.json.data).toMatchObject({ email: 'new@example.com', confirmation: 'sent', apiEndpoint: at('api'), authEndpoint: at('auth') });
    expect(seen.at(-1)).toMatchObject({ host: 'auth.localhost', bearer: undefined, query: expect.stringContaining('signUp') });
    expect(signup.out).not.toContain('new-pw');
    expect(signup.json.meta.next[0].argv.slice(1)).toEqual(expect.arrayContaining(['login', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin']));
    expect((await run(['status'])).json.data.account).toBeNull();

    const refused = await run(['login', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(refused.code).toBe(1);
    expect(refused.json.error).toMatchObject({ code: 'sign-in-refused', details: { serverCode: 'EMAIL_NOT_VERIFIED' } });
    expect(refused.json.error.hint).toMatch(/constructive signup --email <email> --resend/);
    expect(refused.json.meta.next[0].argv.slice(1, 7)).toEqual(['signup', '--api-endpoint', at('api'), '--email', 'new@example.com', '--resend']);
  });

  it('needs --api-endpoint when no backend is chosen, and never takes the password as a flag', async () => {
    const none = await run(['signup', '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(none.code).toBe(2);
    expect(none.json.error).toMatchObject({ code: 'missing-input', message: expect.stringContaining('"constructive signup" needs --api-endpoint'), details: { flag: '--api-endpoint' } });
    expect(seen).toEqual([]);
  });
});
