import type { NextStep } from '@agentic-kit/command';
import { type ExplainedTable, getHost } from '@agentic-kit/db-tools';
import { openStore, OVERRIDE_ENV_VARS, storeDirs } from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { tenantMetaAnswer } from '../../../agentic/db-tools/__tests__/fake-backend';
import { createConstructiveCli } from '../src/cli';
import { accessEntries } from '../src/commands/access';
import { tableAddNext } from '../src/commands/tools';
import { configureTools } from '../src/session';
import { jsonArgv } from '../test-utils/argv';
import { publishedShopEndpoints, readBinding, writeBinding } from '../test-utils/binding';
import { commandContext } from '../test-utils/command-context';
import { storeSignedIn } from '../test-utils/sessions';

type Seen = { host: string; bearer?: string; query: string; input?: Record<string, unknown> };

const NOTES = [{ id: 'n1', body: 'Buy milk', done: false }, { id: 'n2', body: 'Call back', done: true }];
// How many notes the app API counts, when it counts more than NOTES holds.
let noteCount: number | undefined;

const WAITING = '0b6d5c1e-0000-4000-8000-000000000002';
const APPROVED = '0b6d5c1e-0000-4000-8000-000000000003';
const TESTER = '0b6d5c1e-0000-4000-8000-000000000004';
type Membership = { id: string; actorId: string; isOwner: boolean; isAdmin: boolean; isVerified: boolean; isApproved: boolean; isActive: boolean; isBanned: boolean; isDisabled: boolean };
const membership = (actorId: string, state: Partial<Membership> = {}): Membership => ({
  id: `m-${actorId}`, actorId, isOwner: false, isAdmin: false, isVerified: false, isApproved: false, isActive: false, isBanned: false, isDisabled: false, ...state
});
// The members and the membership defaults of the app shop, as its admin plane keeps them.
let members: Membership[];
let defaults: { id: string; isVerified: boolean; isApproved: boolean };
// When the access token of an app sign-in ends.
let appTokenEnds: string;
// What happens while the app makes a user.
let onProvision: (() => void) | undefined;
// The operations whose answer the backend loses on the way back.
let dropped: Set<string>;
// The file the steps of a test user name: in the home directory, outside every project.
// The link of the invite email the app sends to an address: only that email holds the token.
const inviteLink = (email: string, token = 'invite-tok'): string => `https://shop.example.com/signup?invite_token=${token}&email=${encodeURIComponent(email)}&type=app`;
const HOME_PASSWORD_FILE = path.join(os.homedir(), 'test-user.pw');

/** The admin plane of the app shop, as the backend answers its owner: it makes a user with an invite, and approves a member. */
function adminAnswer(query: string, variables: Record<string, any>): unknown {
  const input = variables.input ?? {};
  // A user of the app who is not its admin, as the backend refuses them.
  if (input.email === 'refused@example.com') return { data: { provisionAppUser: null }, errors: [{ message: 'PERMISSION_DENIED', path: ['provisionAppUser'], extensions: { code: 'PERMISSION_DENIED', class: 'public' } }] };
  if (query.includes('provisionAppUser')) {
    if (input.email === 'taken@example.com') return { data: { provisionAppUser: { result: { userId: APPROVED, inviteId: null, created: false } } } };
    if (!members.some((member) => member.actorId === TESTER)) members.push(membership(TESTER));
    return { data: { provisionAppUser: { result: { userId: TESTER, inviteId: 'i-tester', created: true } } } };
  }
  if (query.includes('appInvites')) return { data: { appInvites: { nodes: variables.where?.id?.equalTo === 'i-tester' ? [{ inviteToken: 'sha256-of-invite-tok' }] : [] } } };
  if (query.includes('updateAppMembershipDefault')) {
    defaults = { ...defaults, ...input.appMembershipDefaultPatch };
    return { data: { updateAppMembershipDefault: { appMembershipDefault: defaults } } };
  }
  if (query.includes('updateAppMembership')) {
    const member = members.find((candidate) => candidate.id === input.id);
    Object.assign(member, { isApproved: true, isActive: member.isVerified });
    return { data: { updateAppMembership: { appMembership: member } } };
  }
  if (query.includes('appMembershipDefaults')) return { data: { appMembershipDefaults: { nodes: [defaults] } } };
  const userId = variables.where?.actorId?.equalTo;
  return { data: { appMemberships: { nodes: userId ? members.filter((member) => member.actorId === userId) : members } } };
}

let stash: string;
let project: string;
// A directory outside the project, where a password file may go.
let outside: string;
let savedEnv: NodeJS.ProcessEnv;
let server: http.Server;
let seen: Seen[];
let at: (plane: string) => string;
let published: ReturnType<typeof publishedShopEndpoints>;
let publishedLookupFailure: 'unauthorized' | 'unreachable' | undefined;

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-outside-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  seen = [];
  publishedLookupFailure = undefined;
  noteCount = undefined;
  appTokenEnds = '2030-01-01T00:00:00Z';
  onProvision = undefined;
  dropped = new Set();
  members = [membership('buyer-1', { isOwner: true, isAdmin: true, isVerified: true, isApproved: true, isActive: true }), membership(WAITING, { isVerified: true }), membership(APPROVED, { isVerified: true, isApproved: true, isActive: true })];
  defaults = { id: 'd-1', isVerified: false, isApproved: false };
  // Each plane is a host of its own, as the backend serves them: the app of the database "shop" is auth-shop and api-shop.
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const host = String(req.headers.host).split(':')[0];
      seen.push({ host, bearer: req.headers.authorization?.replace(/^Bearer /, ''), query });
      if (dropped.has(/^\s*(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? '')) {
        seen.at(-1).input = variables?.input ?? variables;
        return req.socket.destroy();
      }
      res.setHeader('content-type', 'application/json');
      if (query.includes('serviceUrl')) {
        if (publishedLookupFailure === 'unreachable') return req.socket.destroy();
        if (publishedLookupFailure === 'unauthorized') {
          res.statusCode = 401;
          return res.end(JSON.stringify({ errors: [{ message: 'The platform credential expired.' }] }));
        }
        const nodes = published.map(({ name, url }) => ({ name: name === 'app' ? 'api' : name, serviceUrl: url }));
        return res.end(JSON.stringify({ data: { apis: { nodes } } }));
      }
      // The liveness probe of the app endpoint, which every bound app answers.
      if (/^\s*\{\s*__typename\s*\}\s*$/.test(query)) return res.end(JSON.stringify({ data: { __typename: 'Query' } }));
      // Both planes have currentUser, and refuse a field User does not have as the backend does.
      if (/\bidd\b/.test(query)) return res.end(JSON.stringify({ errors: [{ message: 'Cannot query field "idd" on type "User". Did you mean "id"?', locations: [{ line: 1, column: 17 }] }] }));
      // The platform rejects the stored key of the person.
      if (query.includes('currentUser')) return res.end(JSON.stringify({ data: { currentUser: null } }));
      if (host === 'auth-shop.localhost' && query.includes('signOut')) return res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      if (host === 'admin-shop.localhost') {
        seen.at(-1).input = variables?.input ?? variables;
        if (query.includes('provisionAppUser')) onProvision?.();
        return res.end(JSON.stringify(adminAnswer(query, variables ?? {})));
      }
      // Both auth planes take a sign-up and resend a confirmation email, and refuse the sign-in of an address not confirmed yet.
      // A sign-up with the invite of the user the app made sets its password, and verifies and approves it; for
      // unverified@example.com the app takes the invite and leaves the user not verified.
      if (host.startsWith('auth') && query.includes('signUp')) {
        seen.at(-1).input = variables?.input;
        if (variables?.input?.email === 'refused-claim@example.com') {
          return res.end(JSON.stringify({ data: { signUp: null }, errors: [{ message: 'INVITE_NOT_FOUND', path: ['signUp'], extensions: { code: 'INVITE_NOT_FOUND', class: 'public' } }] }));
        }
        if (variables?.input?.inviteToken === 'invite-tok' && variables.input.email !== 'unverified@example.com') Object.assign(members.find((member) => member.actorId === TESTER), { isVerified: true, isApproved: true, isActive: true });
        // An invite whose sender may not send approved invites verifies the address and leaves the member to be approved.
        if (variables?.input?.inviteToken === 'unapproved-tok') Object.assign(members.find((member) => member.actorId === TESTER), { isVerified: true });
        return res.end(JSON.stringify({ data: { signUp: { clientMutationId: null } } }));
      }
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
        return res.end(JSON.stringify({ data: { signIn: { result: ok ? { userId: 'buyer-1', accessToken: 'app-token', accessTokenExpiresAt: appTokenEnds, mfaRequired: false } : null } } }));
      }
      // The api plane has none of the app's tables, and refuses a document that names one as the backend does.
      const unknown = /\b(notes|createNote|bogus)\b/.exec(query)?.[1];
      const root = unknown === 'createNote' ? 'Mutation' : 'Query';
      if (host === 'api.localhost' && unknown) return res.end(JSON.stringify({ errors: [{ message: `Cannot query field "${unknown}" on type "${root}".`, locations: [{ line: 1, column: 3 }] }] }));
      if (host === 'api-shop.localhost' && query.includes('__schema')) {
        return res.end(JSON.stringify({ data: { __schema: { queryType: { fields: [{ name: 'notes' }, { name: 'currentUser' }] }, mutationType: { fields: [{ name: 'createNote' }] } } } }));
      }
      if (host === 'api-shop.localhost' && (/\bquery ConstructiveMetaContract\b/.test(query) || query.includes('_meta'))) {
        const field = (name: string, extra = {}) => ({ name, columnName: name, type: { gqlType: name === 'id' ? 'UUID' : 'String', isArray: false }, ...extra });
        const notes = {
          name: 'Note',
          tableName: 'notes',
          query: { all: 'notes', one: 'note', create: 'createNote', update: 'updateNote', delete: 'deleteNote' },
          inflection: { tableType: 'Note' },
          fields: [field('id', { isPrimaryKey: true }), field('body'), field('done', { type: { gqlType: 'Boolean', isArray: false } })]
        };
        return res.end(JSON.stringify(tenantMetaAnswer(query, [notes]) ?? { data: { _meta: { tables: [notes] } } }));
      }
      // The rows of notes the app user sees, as the app API reads a connection.
      if (host === 'api-shop.localhost' && /\bnotes\(/.test(query)) {
        const body = variables?.where?.body?.equalTo;
        const found = NOTES.filter((note) => body === undefined || note.body === body);
        return res.end(JSON.stringify({ data: { notes: { totalCount: noteCount ?? found.length, nodes: found.slice(0, variables?.first) } } }));
      }
      if (host === 'api.localhost' && query.includes('query DatabaseQuery')) {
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
  // The client reaches a *.localhost host on 127.0.0.1. Bound to '::', the port may be one another process holds on
  // 127.0.0.1, and that process then gets the requests.
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  at = (plane) => `http://${plane}.localhost:${port}/graphql`;
  published = publishedShopEndpoints(port);
  writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' }, endpoints: publishedShopEndpoints((server.address() as AddressInfo).port) });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  process.env = savedEnv;
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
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
  writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' }, endpoints: publishedShopEndpoints((server.address() as AddressInfo).port) }, 'dev');
};

describe('the app of this directory', () => {
  it.each([
    ['auth', 'http://identity.example.test/graphql'],
    ['app', 'http://records.example.test/graphql']
  ])('refreshes the %s endpoint before using it and leaves context export cache-only', async (plane, httpUrl) => {
    await addContext();
    const store = openStore(stash);
    storeSignedIn(store);
    const login = ['app', 'login', '--email', 'buyer@example.com', '--password-stdin'];
    if (plane === 'app') expect((await run(login, 'app-pw')).code).toBe(0);
    const database = { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' };
    const cached = published.map((endpoint) => endpoint.name === plane ? { ...endpoint, url: httpUrl } : endpoint);
    writeBinding(project, { database, endpoints: cached }, 'dev');
    const httpsUrl = httpUrl.replace('http:', 'https:');
    published = cached.map((endpoint) => endpoint.name === plane ? { ...endpoint, url: httpsUrl } : endpoint);
    seen.length = 0;
    const realFetch = globalThis.fetch;
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      if (String(url) !== httpsUrl) return realFetch(url, init);
      return Promise.resolve(Response.json({ data: plane === 'auth'
        ? { signIn: { result: { userId: 'buyer-1', accessToken: 'app-token', mfaRequired: false } } }
        : { tasks: { nodes: [] } } }));
    });
    try {
      const exported = await run(['context', 'export']);
      expect(exported.json.data.context.targets[plane].endpoint).toBe(httpUrl);
      expect(seen).toHaveLength(0);
      expect(fetch).not.toHaveBeenCalled();

      const result = plane === 'auth'
        ? await run(login, 'app-pw')
        : await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);
      expect(result.json).toMatchObject({ data: plane === 'auth' ? { account: { userId: 'buyer-1' } } : { tasks: { nodes: [] } } });
      expect(result.code).toBe(0);
      expect(seen).toEqual([expect.objectContaining({ host: 'api.localhost', bearer: 'token', query: expect.stringContaining('serviceUrl') })]);
      const requests = fetch.mock.calls.filter(([url]) => String(url) === httpsUrl);
      expect(requests).toHaveLength(1);
      expect(new Headers(requests[0][1]?.headers).get('Authorization')).toBe(plane === 'app' ? 'Bearer app-token' : null);
      const saved = store.getProject(readBinding(project)?.id as string)?.apis.find(({ network }) => network === 'dev');
      expect(saved?.endpoints.find(({ name }) => name === plane)?.url).toBe(httpsUrl);
    } finally {
      fetch.mockRestore();
    }
  });

  it.each(['unauthorized', 'unreachable'] as const)('keeps an app session usable when the platform lookup is %s', async (failure) => {
    await addContext();
    expect((await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw')).code).toBe(0);
    storeSignedIn(openStore(stash));
    publishedLookupFailure = failure;
    seen.length = 0;

    const result = await run(['api', 'query', '{ tasks { nodes { id } } }', '--plane', 'app']);

    expect(result.code).toBe(0);
    expect(seen[0]).toMatchObject({ host: 'api.localhost', bearer: 'token', query: expect.stringContaining('serviceUrl') });
    expect(seen.at(-1)).toMatchObject({ host: 'api-shop.localhost', bearer: 'app-token' });
  });

  it('does not send an app password when published endpoints do not match the binding', async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    published = published.map((endpoint) => endpoint.name === 'auth'
      ? { ...endpoint, url: 'https://other.example.test/graphql' }
      : endpoint);
    seen.length = 0;

    const result = await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');

    expect(result.json.error).toMatchObject({ code: 'failed', message: expect.stringContaining('unrecognized auth endpoint') });
    expect(seen).toEqual([expect.objectContaining({ host: 'api.localhost', query: expect.stringContaining('serviceUrl') })]);
  });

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

  it('plans against the published TLS endpoint without changing projects.json in a dry run', async () => {
    await addContext();
    expect((await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw')).code).toBe(0);
    const store = openStore(stash);
    storeSignedIn(store);
    const httpUrl = 'http://records.example.test/graphql';
    const httpsUrl = 'https://records.example.test/graphql';
    const cached = published.map((endpoint) => endpoint.name === 'app' ? { ...endpoint, url: httpUrl } : endpoint);
    writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' }, endpoints: cached }, 'dev');
    published = cached.map((endpoint) => endpoint.name === 'app' ? { ...endpoint, url: httpsUrl } : endpoint);
    const projectsFile = path.join(storeDirs(store).config, 'projects.json');
    const before = fs.readFileSync(projectsFile, 'utf8');
    seen.length = 0;

    const result = await run(['api', 'mutate', 'mutation { deleteTask(input: { id: "t1" }) { clientMutationId } }', '--plane', 'app', '--dry-run']);

    expect(result.code).toBe(0);
    expect(result.json.data.plan.target).toMatchObject({ apiEndpoint: httpsUrl });
    expect(seen).toEqual([expect.objectContaining({ host: 'api.localhost', query: expect.stringContaining('serviceUrl') })]);
    expect(fs.readFileSync(projectsFile, 'utf8')).toBe(before);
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
    expect(refused.json.error.hint).toMatch(/forgotPassword on the app-auth plane .*resetPassword/);
    expect(refused.json.meta.next.map((step: { command: string }) => step.command)).toEqual(['constructive api describe forgotPassword --plane app-auth', 'constructive app members']);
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

describe('the members of the app of this directory', () => {
  const signedInToApp = async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
  };
  const stepWords = (json: { meta: { next?: Array<{ argv: string[] }> } }) => (json.meta.next ?? []).map((step) => step.argv.slice(1).filter((word) => word !== '--json'));

  it('lists each member with their state and what a new member starts with, read on the admin plane of the app as the app sign-in, with a step that approves each member who waits', async () => {
    await signedInToApp();
    const { code, json } = await run(['app', 'members']);
    expect(code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'admin-shop.localhost', bearer: 'app-token' });
    expect(json.data.members).toEqual([
      expect.objectContaining({ userId: 'buyer-1', isOwner: true, isActive: true }),
      expect.objectContaining({ userId: WAITING, isVerified: true, isApproved: false, isActive: false }),
      expect.objectContaining({ userId: APPROVED, isApproved: true })
    ]);
    expect(json.data.defaults).toEqual({ isVerified: false, isApproved: false });
    expect(stepWords(json)).toEqual([['app', 'members', 'approve', WAITING], ['app', 'members', 'add', '<email>', '--save-password', HOME_PASSWORD_FILE]]);

    const text = (await run(['app', 'members', '--format', 'text'])).out;
    expect(text).toMatch(/^buyer-1 +owner +yes +yes +yes +you: buyer@example\.com$/m);
    expect(text).toMatch(new RegExp(`^${WAITING} +member +yes +no +no$`, 'm'));
    expect(text).toMatch(/New members start not verified and not approved\./);
  });

  it('gives approve steps for the three newest members who wait, the newest first', async () => {
    await signedInToApp();
    const later = ['0b6d5c1e-0000-4000-8000-000000000005', '0b6d5c1e-0000-4000-8000-000000000006', '0b6d5c1e-0000-4000-8000-000000000007'];
    members.push(...later.map((userId) => membership(userId)));
    const { json } = await run(['app', 'members']);
    expect(stepWords(json).slice(0, 3)).toEqual([...later].reverse().map((userId) => ['app', 'members', 'approve', userId]));
  });

  it('warns that the list holds only what the app user signed in may see when that user is not the owner or an admin, with the step that signs in as the owner', async () => {
    await signedInToApp();
    Object.assign(members[0], { isOwner: false, isAdmin: false });
    const { code, json } = await run(['app', 'members']);
    expect(code).toBe(0);
    expect(json.meta.warnings).toEqual([expect.stringMatching(/^buyer@example\.com is not the owner or an admin of the app shop, so the list holds only the members that user may see\./)]);
    expect(stepWords(json)).toEqual([['app', 'login', '--email', 'dev@example.com']]);
  });

  it("refuses with no app sign-in before it sends anything to the app, and its step signs in to the app with the person's own email", async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    for (const argv of [['app', 'members'], ['app', 'members', 'add', 'tester@example.com', '--password-stdin', '--yes'], ['app', 'members', 'approve', WAITING, '--yes']]) {
      const { code, json } = await run(argv, 'test-pw');
      expect(code).toBe(4);
      expect(json.error.code).toBe('app-signed-out');
      expect(stepWords(json)).toEqual([['app', 'login', '--email', 'dev@example.com']]);
      expect(json.meta.next[0].when).toMatch(/^Only with the person's own password/);
    }
    expect(seen.filter((call) => call.host === 'admin-shop.localhost' || /signUp/.test(call.query))).toEqual([]);
  });

  it('makes a test user in two runs: the owner makes it and the app mails its invite, then the link of that email takes the invite with a new password, which goes only to a file that only the person reads', async () => {
    await signedInToApp();
    const file = path.join(fs.realpathSync(outside), 'tester.pw');
    const argv = ['app', 'members', 'add', 'tester@example.com', '--save-password', path.join(outside, 'tester.pw')];

    const invited = await run([...argv, '--yes']);
    expect(invited.code).toBe(0);
    expect(invited.json.data).toMatchObject({ user: { userId: TESTER, email: 'tester@example.com' }, invited: true });
    expect(invited.json.data.member).toBeUndefined();
    expect(seen.find((call) => /provisionAppUser/.test(call.query))).toMatchObject({ host: 'admin-shop.localhost', bearer: 'app-token', input: { email: 'tester@example.com' } });
    // The app serves the owner no token of an addressed invite, so the command asks for none and claims nothing.
    expect(seen.filter((call) => /signUp|appInvites/.test(call.query))).toEqual([]);
    expect(fs.existsSync(file)).toBe(false);
    expect(stepWords(invited.json)).toEqual([[...argv, '--invite-stdin']]);

    const { code, json, out, err } = await run([...argv, '--invite-stdin', '--yes'], inviteLink('tester@example.com'));
    expect(code).toBe(0);
    expect(json.data).toMatchObject({ user: { userId: TESTER, email: 'tester@example.com' }, member: { isVerified: true, isApproved: true, isActive: true } });
    expect(fs.realpathSync(json.data.passwordFile)).toBe(file);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const password = fs.readFileSync(file, 'utf8');
    expect(password.length).toBeGreaterThanOrEqual(24);

    const claim = seen.find((call) => /signUp/.test(call.query));
    expect(claim).toMatchObject({ host: 'auth-shop.localhost', bearer: undefined, input: { email: 'tester@example.com', password, inviteToken: 'invite-tok' } });
    expect(seen.filter((call) => /appInvites/.test(call.query))).toEqual([]);
    expect(out + err).not.toContain(password);
    expect(out + err).not.toContain('invite-tok');
    expect(stepWords(json)).toEqual([['app', 'login', '--email', 'tester@example.com', '--password-stdin']]);
  });

  it('sends nothing for a link that is no invite link or is the invite of another address, and says the app did not take a link it does not know', async () => {
    await signedInToApp();
    const argv = ['app', 'members', 'add', 'tester@example.com', '--save-password', path.join(outside, 'tester.pw'), '--invite-stdin', '--yes'];
    for (const link of ['https://shop.example.com/verify-email?email_id=0b6d5c1e-0000-4000-8000-000000000009&verification_token=tok', inviteLink('other@example.com'), 'invite-tok']) {
      const { code, json } = await run(argv, link);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--invite-stdin' } });
    }
    expect(seen.filter((call) => call.host === 'admin-shop.localhost' || /signUp/.test(call.query))).toEqual([]);
    expect(fs.existsSync(path.join(outside, 'tester.pw'))).toBe(false);

    // The app answers a sign-up with a token it does not know as it answers any other, and the member stays as it was.
    const stale = await run(argv, inviteLink('tester@example.com', 'sha256-of-invite-tok'));
    expect(stale.code).toBe(1);
    expect(stale.json.error.message).toMatch(/did not take the invite of tester@example\.com with that link/);
    expect(members.find((member) => member.actorId === TESTER)).toMatchObject({ isVerified: false, isApproved: false });
  });

  it('names the step that approves a test user the invite left not approved', async () => {
    await signedInToApp();
    const { code, json } = await run(['app', 'members', 'add', 'tester@example.com', '--password-stdin', '--invite-stdin', '--yes'], `${inviteLink('tester@example.com', 'unapproved-tok')}\nchosen-pw`);
    expect(code).toBe(0);
    expect(json.data.member).toMatchObject({ isVerified: true, isApproved: false });
    expect(stepWords(json)).toEqual([['app', 'members', 'approve', TESTER], ['app', 'login', '--email', 'tester@example.com', '--password-stdin']]);
  });

  it('plans with the link and no password given, and the step it names applies that plan', async () => {
    await signedInToApp();
    const planned = await run(['app', 'members', 'add', 'tester@example.com', '--invite-stdin', '--dry-run']);
    expect(planned.code).toBe(0);
    const step: string[] = planned.json.meta.next[0].argv.slice(1);
    expect(step).toEqual(['app', 'members', 'add', 'tester@example.com', '--invite-stdin', '--json', '--password-stdin', '--approve', planned.json.data.planId]);
    const applied = await run(step, `${inviteLink('tester@example.com')}\nchosen-pw`);
    expect(applied.code).toBe(0);
    expect(applied.json.data.member).toMatchObject({ isVerified: true, isApproved: true });
  });

  it('takes the password from stdin; an address with an account, a file that exists or a run under --as changes nothing, and a refusal points to the owner', async () => {
    await signedInToApp();
    const piped = await run(['app', 'members', 'add', 'tester@example.com', '--password-stdin', '--invite-stdin', '--yes'], `${inviteLink('tester@example.com')}\nchosen-pw`);
    expect(piped.code).toBe(0);
    expect(seen.find((call) => /signUp/.test(call.query)).input).toMatchObject({ password: 'chosen-pw' });
    expect(piped.out + piped.err).not.toContain('chosen-pw');

    const before = seen.length;
    const taken = await run(['app', 'members', 'add', 'taken@example.com', '--save-password', path.join(outside, 'taken.pw'), '--yes']);
    expect(taken.code).toBe(1);
    expect(taken.json.error).toMatchObject({ code: 'conflict', message: expect.stringMatching(/has an account of taken@example\.com already/) });
    expect(fs.existsSync(path.join(outside, 'taken.pw'))).toBe(false);
    expect(seen.slice(before).filter((call) => /signUp|appInvites/.test(call.query))).toEqual([]);

    fs.writeFileSync(path.join(project, 'kept.pw'), 'kept');
    const sent = seen.length;
    const exists = await run(['app', 'members', 'add', 'tester@example.com', '--save-password', 'kept.pw', '--yes']);
    expect(exists.code).toBe(2);
    expect(exists.json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--save-password' } });
    expect(fs.readFileSync(path.join(project, 'kept.pw'), 'utf8')).toBe('kept');
    const agent = await run(['app', 'members', 'add', 'tester@example.com', '--save-password', 'new.pw', '--as', 'helper', '--yes']);
    expect(agent.code).toBe(2);
    expect(agent.json.error.details).toMatchObject({ flag: '--as' });
    expect(seen.length).toBe(sent);

    const refused = await run(['app', 'members', 'add', 'refused@example.com', '--password-stdin', '--yes'], 'pw-12345678');
    expect(refused.json.error.code).toBe('permission-denied');
    expect(stepWords(refused.json)).toEqual([['app', 'login', '--email', 'dev@example.com']]);
  });

  it('writes no password file inside the project, also through a link, and names a file outside it', async () => {
    await signedInToApp();
    fs.mkdirSync(path.join(project, 'secrets'));
    fs.symlinkSync(project, path.join(outside, 'into-project'));
    for (const file of ['tester.pw', path.join('secrets', 'tester.pw'), path.join(outside, 'into-project', 'tester.pw')]) {
      const { code, json } = await run(['app', 'members', 'add', 'tester@example.com', '--save-password', file, '--dry-run']);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('inside the project'), details: { flag: '--save-password' } });
      expect(json.error.hint).toContain(HOME_PASSWORD_FILE);
    }
    expect(seen.filter((call) => call.host === 'admin-shop.localhost' || /signUp/.test(call.query))).toEqual([]);
    expect(fs.readdirSync(project).sort()).toEqual(['.constructive', 'secrets']);
    expect(fs.readdirSync(path.join(project, 'secrets'))).toEqual([]);
  });

  it('refuses a password file in a directory the run cannot write to before it makes the user', async () => {
    await signedInToApp();
    fs.mkdirSync(path.join(outside, 'locked'), { mode: 0o500 });
    const { code, json } = await run(['app', 'members', 'add', 'tester@example.com', '--save-password', path.join(outside, 'locked', 'tester.pw'), '--yes']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('cannot write to'), details: { flag: '--save-password' } });
    expect(seen.filter((call) => call.host === 'admin-shop.localhost')).toEqual([]);
  });

  it('refuses a password file whose parent is a file before it makes the user', async () => {
    await signedInToApp();
    fs.writeFileSync(path.join(outside, 'plain'), '');
    const { code, json } = await run(['app', 'members', 'add', 'tester@example.com', '--save-password', path.join(outside, 'plain', 'tester.pw'), '--yes']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--save-password' } });
    expect(seen.filter((call) => call.host === 'admin-shop.localhost')).toEqual([]);
  });

  it('suggests a password file that does not exist yet for the next test user', async () => {
    const home = jest.spyOn(jest.requireActual<typeof os>('os'), 'homedir').mockReturnValue(outside);
    try {
      fs.writeFileSync(path.join(outside, 'test-user.pw'), 'kept');
      await signedInToApp();
      const { json } = await run(['app', 'members']);
      expect(stepWords(json).at(-1)).toEqual(['app', 'members', 'add', '<email>', '--save-password', path.join(outside, 'test-user-2.pw')]);
    } finally {
      home.mockRestore();
    }
  });

  it('takes the invite on the auth plane of the app it planned for, when the directory is bound to another database after the plan', async () => {
    await signedInToApp();
    onProvision = () => writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000009', name: 'other' } }, 'dev');
    const { code } = await run(['app', 'members', 'add', 'tester@example.com', '--password-stdin', '--invite-stdin', '--yes'], `${inviteLink('tester@example.com')}\nchosen-pw`);
    expect(code).toBe(0);
    expect(seen.filter((call) => /signUp/.test(call.query)).map((call) => call.host)).toEqual(['auth-shop.localhost']);
  });

  it('keeps the password file once the app took the claim of the invite or its answer was lost, and names it; only a claim the app refused removes it', async () => {
    await signedInToApp();
    // Not verified after the claim, the answer to the claim lost, the read after the claim lost.
    for (const [email, operation] of [['unverified@example.com', 'none'], ['tester@example.com', 'SignUp'], ['tester@example.com', 'AppMembershipQuery']]) {
      dropped = new Set([operation]);
      const file = path.join(outside, `${operation}.pw`);
      const { code, json } = await run(['app', 'members', 'add', email, '--save-password', file, '--invite-stdin', '--yes'], inviteLink(email));
      expect(code).toBe(1);
      expect(fs.readFileSync(file, 'utf8')).toBe(seen.filter((call) => /signUp/.test(call.query)).at(-1).input.password);
      expect(json.error.message).toContain(`kept in ${file}`);
      expect(json.error.message).toMatch(/may have set it/);
      expect(json.error.hint).toContain(TESTER);
      expect(stepWords(json)[0]).toEqual(['app', 'members']);
    }

    dropped = new Set();
    const refused = await run(['app', 'members', 'add', 'refused-claim@example.com', '--save-password', path.join(outside, 'refused.pw'), '--invite-stdin', '--yes'], inviteLink('refused-claim@example.com'));
    expect(refused.code).toBe(1);
    expect(seen.at(-1).input).toMatchObject({ email: 'refused-claim@example.com' });
    expect(fs.existsSync(path.join(outside, 'refused.pw'))).toBe(false);
  });

  it('approves a member who waits by user id, says so of one approved already, and names no member it does not find', async () => {
    await signedInToApp();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    const approved = await run(['app', 'members', 'approve', WAITING, '--yes']);
    expect(approved.code).toBe(0);
    expect(seen.at(-1)).toMatchObject({ host: 'admin-shop.localhost', bearer: 'app-token', query: expect.stringContaining('updateAppMembership'), input: { id: `m-${WAITING}` } });
    expect(approved.json.data.member).toMatchObject({ userId: WAITING, isApproved: true, isActive: true });

    const before = seen.length;
    const again = await run(['app', 'members', 'approve', APPROVED, '--yes', '--format', 'text']);
    expect(again.code).toBe(0);
    expect(again.err).toMatch(/approved already; nothing changed/);
    expect(seen.slice(before).filter((call) => /updateAppMembership/.test(call.query))).toEqual([]);

    const unknown = await run(['app', 'members', 'approve', '0b6d5c1e-0000-4000-8000-0000000000ff', '--yes']);
    expect(unknown.code).toBe(1);
    expect(unknown.json.error.code).toBe('not-found');
    expect(stepWords(unknown.json)).toEqual([['app', 'members']]);
  });

  it('sets what a new member starts with, changes nothing when it is so already, and needs a flag', async () => {
    await signedInToApp();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    const set = await run(['app', 'members', 'defaults', '--approved', '--yes']);
    expect(set.code).toBe(0);
    expect(seen.at(-1).input).toEqual({ id: 'd-1', appMembershipDefaultPatch: { isApproved: true } });
    expect(set.json.data.defaults).toEqual({ isVerified: false, isApproved: true });

    const same = await run(['app', 'members', 'defaults', '--no-verified', '--dry-run']);
    expect(same.json.data.plan.message).toMatch(/nothing changes/);

    const none = await run(['app', 'members', 'defaults', '--yes']);
    expect(none.code).toBe(2);
    expect(none.json.error.code).toBe('missing-input');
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

    const before = seen.length;
    await run(argv.includes('--yes') ? [...words, '--yes'] : words);
    expect(seen.slice(before).filter((call) => call.query === argv[2]).map((call) => call.host)).toEqual(['api-shop.localhost']);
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
    // The read needs no `__type`, which an app can turn off, and asks for no part of a table it does not use.
    const read = seen.find((call) => call.query.includes('query ConstructiveMeta {'))?.query;
    expect(read).toContain('tableName');
    expect(read).not.toMatch(/\bfields\b|\bscope\b/);
    expect(seen.filter((call) => call.query.includes('__type('))).toEqual([]);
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

  it('refuses stdin with more lines than the values it reads, and sends none of them as a password', async () => {
    await addContext();
    const link = 'http://app.localhost/verify-email?email_id=0f0e0d0c-0000-4000-8000-000000000001&verification_token=tok-1&type=sign_up';
    const before = seen.length;
    const confirm = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], `${link}\n${link}\nsecond-pw\n`);
    expect(confirm.code).toBe(2);
    expect(confirm.json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('stdin held 3 lines'), details: { flag: '--password-stdin' } });
    expect(confirm.json.error.message).toContain('the link of the confirmation email once');
    const login = await run(['app', 'login', '--email', 'second@example.com', '--password-stdin'], 'second-pw\nextra-x9');
    expect(login.code).toBe(2);
    expect(login.json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('stdin held 2 lines'), details: { flag: '--password-stdin' } });
    expect(seen.filter((call, i) => i >= before && /verifyEmail|signIn/.test(call.query))).toEqual([]);
    expect(confirm.out + confirm.err + login.out + login.err).not.toMatch(/second-pw|tok-1|extra-x9/);
  });

  it('refuses an empty stdin, says that what was piped in was empty and what stdin must hold, and steps to the same run', async () => {
    await addContext();
    const before = seen.length;
    const login = await run(['app', 'login', '--email', 'second@example.com', '--password-stdin'], '');
    expect(login.code).toBe(2);
    expect(login.json.error).toMatchObject({ code: 'invalid-input', message: "--password-stdin reads the person's password from stdin as one line, and stdin was empty, so nothing was sent.", details: { flag: '--password-stdin' } });
    expect(login.json.error.cause).toMatch(/unset or empty/);
    expect(login.json.error.hint).toContain('printf %s "$PASSWORD" | constructive app login --email second@example.com --password-stdin');
    expect(login.json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).filter((word) => word !== '--json'))).toEqual([['app', 'login', '--email', 'second@example.com', '--password-stdin']]);
    const confirm = await run(['app', 'signup', '--email', 'second@example.com', '--confirm', '--password-stdin'], '\n');
    expect(confirm.json.error.message).toMatch(/^--password-stdin reads two lines from stdin, the link of the confirmation email once .*, and stdin was empty/);
    expect(seen.filter((call, i) => i >= before && /verifyEmail|signIn/.test(call.query))).toEqual([]);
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
    expect(wrong.json.error.hint).toMatch(/^Run `constructive app signup --email <email> --confirm` again with the link of the newest email/);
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
    expect(refused.code).toBe(4);
    expect(refused.json.error).toMatchObject({ code: 'sign-in-refused', userActionRequired: true, details: { serverCode: 'EMAIL_NOT_VERIFIED' } });
    expect(refused.json.error.hint).toMatch(/confirmation email.*constructive app signup --email <email> --resend/);
    expect(refused.json.error.hint).toMatch(/^Give the link of the newest confirmation email .*--confirm`/);
    expect(refused.json.error.hint).not.toMatch(/ask an administrator/);
    expect(refused.json.meta.next[0].argv.slice(1, 6)).toEqual(['app', 'signup', '--email', 'new@example.com', '--resend']);

    const resent = await run(['app', 'signup', '--email', 'new@example.com', '--resend']);
    expect(resent.code).toBe(0);
    expect(resent.json.data).toMatchObject({ confirmation: 'sent' });
    const resentText = await run(['app', 'signup', '--email', 'new@example.com', '--resend', '--format', 'text']);
    expect(resentText.out + resentText.err).toMatch(/links of earlier emails stop working, and the new one can take some seconds/);
    expect(seen.at(-1)).toMatchObject({ host: 'auth-shop.localhost', query: expect.stringContaining('sendVerificationEmail') });
    const none = await run(['app', 'signup', '--email', 'confirmed@example.com', '--resend', '--format', 'text']);
    expect(none.code).toBe(0);
    expect(none.out + none.err).toMatch(/sent no confirmation email to confirmed@example\.com/);
  });

  it("tells a run with no app sign-in that the app needs the person's own sign-in, as a step for the person, and gives no way around it", async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    const { json } = await run(['records', 'list', 'notes']);
    expect(json.error).toMatchObject({ code: 'app-signed-out', hint: expect.stringMatching(/^The app needs the person's own sign-in: .*Only the person has their password/) });
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).filter((word) => word !== '--json'))).toEqual([
      ['app', 'login', '--email', '<email>'],
      ['app', 'login', '--browser']
    ]);
    expect(json.meta.next[0].when).toMatch(/^Only with the person's own password/);
    expect(json.meta.next[1].when).toMatch(/^Only in the person's own terminal/);
  });
});

describe('the steps that act as the app sign-in', () => {
  const notes: ExplainedTable = { name: 'notes', rules: [], grants: [], rowSecurity: true, findings: [] };
  const words = (steps: NextStep[]) => steps.map((step) => step.argv.slice(1).filter((word) => word !== '--json'));
  const nextOf = (name: string) => accessEntries.find((entry) => entry.options.name === name).options.next;

  it("put the person's own sign-in to the app first when no one is signed in to it, and wait for it; with an app sign-in they are as before", async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    const { ctx } = await commandContext([], { env: process.env, cwd: project });
    const signIn = ['app', 'login', '--email', 'dev@example.com'];
    const browserSignIn = ['app', 'login', '--browser'];
    const testUser = [['app', 'members', 'add', '<email>', '--save-password', HOME_PASSWORD_FILE], ['app', 'login', '--email', '<email>', '--password-stdin']];

    for (const name of ['access explain', 'access set', 'access add']) {
      const steps = await nextOf(name)({ tables: [notes] }, { table_name: 'notes' }, ctx);
      const first = steps.findIndex((step) => step.argv[1] === 'app');
      expect(words(steps.slice(first))).toEqual([signIn, browserSignIn, ...testUser]);
      expect(steps[first].when).toMatch(/^Only with the person's own password/);
      expect(steps[first + 1].when).toMatch(/^Only in the person's own terminal/);
      expect(steps.slice(first + 2).map((step) => step.when)).toEqual([expect.stringMatching(/^Only once the person is signed in to the app/), expect.stringMatching(/^Only once/)]);
    }
    const added = await tableAddNext({ tables: [{ name: 'notes', fields: [] }] } as unknown as Parameters<typeof tableAddNext>[0], ctx);
    expect(words(added).slice(-3)).toEqual([signIn, browserSignIn, ['records', 'add', 'notes', '--records', '<json>']]);
    expect(added.at(-1).when).toMatch(/^Only once the person is signed in to the app/);
    const status = await run(['status']);
    expect(words(status.json.meta.next)).toContainEqual(signIn);
    expect(words(status.json.meta.next)).toContainEqual(browserSignIn);

    await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw');
    const steps = await nextOf('access add')({ tables: [notes] }, { table_name: 'notes' }, ctx);
    expect(words(steps)).toEqual([['access', 'explain', 'notes'], ...testUser]);
    expect(steps.filter((step) => step.when)).toEqual([]);
    expect(words(await tableAddNext({ tables: [{ name: 'notes', fields: [] }] } as unknown as Parameters<typeof tableAddNext>[0], ctx)).at(-1)).toEqual(['records', 'add', 'notes', '--records', '<json>']);
    expect(words((await run(['status'])).json.meta.next)).not.toContainEqual(signIn);
  });

  it('count an app sign-in whose access token has ended as none, as the record tools do', async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    appTokenEnds = '2020-01-01T00:00:00Z';
    expect((await run(['app', 'login', '--email', 'buyer@example.com', '--password-stdin'], 'app-pw')).code).toBe(0);
    const { ctx } = await commandContext([], { env: process.env, cwd: project });
    const added = await tableAddNext({ tables: [{ name: 'notes', fields: [] }] } as unknown as Parameters<typeof tableAddNext>[0], ctx);
    expect(words(added).slice(-3)).toEqual([['app', 'login', '--email', 'dev@example.com'], ['app', 'login', '--browser'], ['records', 'add', 'notes', '--records', '<json>']]);
    expect(added.at(-1).when).toMatch(/^Only once the person is signed in to the app/);
  });

  it('end the access explain prose with the test users, which it says the owner makes with the person\'s app sign-in', async () => {
    await addContext();
    storeSignedIn(openStore(stash));
    const { session } = await commandContext([], { env: process.env, cwd: project });
    configureTools(session);
    expect(getHost().testRulesHint).toMatch(/^Test these rules for real as two users of the app, .*: with the person's own app sign-in as the owner \(app login\), `constructive app members add/);
  });
});

describe('signup', () => {
  it('asks the auth plane of the backend --api-endpoint names for an account, stores nothing, and gives the login step to that backend', async () => {
    const before = await run(['status']);
    expect(before.json.data.backend).toBeNull();
    expect(before.json.meta.next[0].argv.slice(1, 4)).toEqual(['context', 'add', '--help']);
    await addContext();

    const signup = await run(['signup', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(signup.code).toBe(0);
    expect(signup.json.data).toMatchObject({ email: 'new@example.com', confirmation: 'sent', apiEndpoint: at('api'), authEndpoint: at('auth') });
    expect(seen.at(-1)).toMatchObject({ host: 'auth.localhost', bearer: undefined, query: expect.stringContaining('signUp') });
    expect(signup.out).not.toContain('new-pw');
    expect(signup.json.meta.next[0].argv.slice(1)).toEqual(expect.arrayContaining(['login', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin']));
    expect((await run(['status'])).json.data.account).toBeNull();

    const refused = await run(['login', '--api-endpoint', at('api'), '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(refused.code).toBe(4);
    expect(refused.json.error).toMatchObject({ code: 'sign-in-refused', userActionRequired: true, details: { serverCode: 'EMAIL_NOT_VERIFIED' } });
    expect(refused.json.error.hint).toMatch(/constructive signup --email <email> --resend/);
    expect(refused.json.meta.next[0].argv.slice(1, 7)).toEqual(['signup', '--api-endpoint', at('api'), '--email', 'new@example.com', '--resend']);
  });

  it('needs a configured backend when none is chosen, and never takes the password as a flag', async () => {
    const none = await run(['signup', '--email', 'new@example.com', '--password-stdin'], 'new-pw');
    expect(none.code).toBe(2);
    expect(none.json.error).toMatchObject({ code: 'missing-input', message: expect.stringContaining('"constructive signup" needs a configured backend') });
    expect(seen).toEqual([]);
  });
});
