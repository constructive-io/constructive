import { openStore, OVERRIDE_ENV_VARS, readBackend, stashDirectories } from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

// The agent store is not exported; these write an agent's record and token as agent add would.
import { openStore as openSourceStore } from '../../../agentic/session/src/account-store';
import { writeAgent, writeCachedToken } from '../../../agentic/session/src/agent-store';
import { createConstructiveCli } from '../src/cli';
import { versionRequest } from '../src/commands/account';
import { jsonArgv } from '../test-utils/argv';
import { publishedShopEndpoints, writeBinding } from '../test-utils/binding';
import { storeSignedIn } from '../test-utils/sessions';
import { shellWords } from '../test-utils/shell-words';

type Reply = { status?: number; body: unknown };
type Seen = { host: string; path: string; authorization?: string; body: { query: string; variables?: unknown; operationName?: string } };

const PLANES = ['api', 'auth', 'modules', 'agent', 'compute'];
const API_KEY = 'test-api-key';

let server: http.Server;
let base: string;
let seen: Seen[];
let reply: (request: Seen) => Reply;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const host = String(req.headers.host).split(':')[0];
      const request: Seen = { host, path: req.url, authorization: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined };
      // The check of the credential a change makes before its plan is shown; `seen` keeps what the command sends.
      if ((req.url === '/auth/graphql' || host === 'auth.localhost') && /currentUser/.test(request.body?.query ?? '')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: { currentUser: { id: 'user-1' } } }));
        return;
      }
      seen.push(request);
      const { status = 200, body } = reply(request);
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  // The client reaches a *.localhost host on 127.0.0.1 too. Bound to '::', the port may be one another process holds on
  // 127.0.0.1, and that process then gets the requests.
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;

beforeEach(() => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  seen = [];
  reply = () => ({ body: { data: { ok: true } } });

  const store = openStore(stash);
  const targets = Object.fromEntries(PLANES.map((plane) => [plane, { endpoint: `${base}/${plane}/graphql` }]));
  store.createContext('fake.test', { endpoint: `${base}/api/graphql`, targets });
  store.setCurrentContext('fake.test');
  storeSignedIn(store, 'fake.test', { userId: 'user-1', accessToken: 'test-token', apiKey: API_KEY });
});

afterEach(() => {
  process.env = savedEnv;
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
});

async function run(argv: string[], stdinText?: string) {
  let out = '';
  const stdout = new Writable({ write(chunk, _encoding, done) { out += chunk; done(); } });
  const stdin = new PassThrough();
  if (stdinText !== undefined) stdin.end(stdinText);
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin, stdout, stderr: new PassThrough(), env: process.env, cwd: project });
  return { code, out, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

describe('api query and api mutate', () => {
  it('declares one effect per command', async () => {
    const { json } = await run(['--llms', '--json']);
    const effects = Object.fromEntries(json.commands.map((command: { name: string; effect: string }) => [command.name, command.effect]));
    expect(effects).toMatchObject({ 'api query': 'read', 'api mutate': 'write', 'api search': 'read', 'api describe': 'read' });
  });

  it('runs a query at once on the api plane, with the session credential', async () => {
    reply = () => ({ body: { data: { databases: { totalCount: 2 } } } });
    const { code, json } = await run(['api', 'query', '{ databases { totalCount } }']);
    expect(code).toBe(0);
    expect(json.data).toEqual({ databases: { totalCount: 2 } });
    expect(seen).toEqual([expect.objectContaining({ path: '/api/graphql', authorization: `Bearer ${API_KEY}` })]);
  });

  it('sends to the plane --plane names, with the variables and the operation name', async () => {
    const { code } = await run([
      'api', 'query', 'query A { a } query B { b }', '--plane', 'modules', '--variables', '{"first":3}', '--operation-name', 'B'
    ]);
    expect(code).toBe(0);
    expect(seen).toEqual([
      expect.objectContaining({
        path: '/modules/graphql',
        authorization: `Bearer ${API_KEY}`,
        body: { query: 'query A { a } query B { b }', variables: { first: 3 }, operationName: 'B' }
      })
    ]);
  });

  it('reads the variables from stdin with -, and refuses stdin for both the document and the variables', async () => {
    expect((await run(['api', 'query', 'query Q($first: Int) { a(first: $first) }', '--variables', '-'], '{"first":5}')).code).toBe(0);
    expect(seen[0].body.variables).toEqual({ first: 5 });

    const both = await run(['api', 'query', '-', '--variables', '-'], '{ a }');
    expect(both.code).toBe(2);
    expect(both.json.error.code).toBe('invalid-input');
    expect(seen).toHaveLength(1);
  });

  it('refuses variables that are not a JSON object, before anything is sent', async () => {
    const { code, json } = await run(['api', 'query', '{ a }', '--variables', '[1,2]']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--variables' } });
    expect(seen).toEqual([]);
  });

  it('reads the document from stdin with -, and from a file with @path', async () => {
    fs.writeFileSync(path.join(project, 'q.graphql'), '{ fromFile }');
    expect((await run(['api', 'query', '-'], '{ fromStdin }')).code).toBe(0);
    expect((await run(['api', 'query', '@q.graphql'])).code).toBe(0);
    expect(seen.map((request) => request.body.query)).toEqual(['{ fromStdin }', '{ fromFile }']);
  });

  it.each([
    [['api', 'query', 'mutation { createThing { id } }'], 'constructive api mutate'],
    [['api', 'query', 'subscription { onThing { id } }'], 'constructive api mutate'],
    [['api', 'mutate', '{ things { id } }'], 'constructive api query']
  ])('refuses %j, which belongs to the other command, before anything is sent', async (argv, other) => {
    const { code, json } = await run(argv);
    expect(code).toBe(2);
    expect(json.error.code).toBe('invalid-input');
    expect(json.meta.next[0].command).toMatch(new RegExp(`^${other} `));
    expect(seen).toEqual([]);
  });

  it.each([
    [['api', '--json', 'query', 'mutation { x }']],
    [['--fields', 'query', 'api', 'query', 'mutation { x }']]
  ])('gives %j a next step that runs api mutate with the same flags, and rewrites no flag value', async (argv) => {
    const refused = await run(argv);
    expect(refused.code).toBe(2);
    const { argv: next } = refused.json.meta.next[0];
    expect(next[0]).toBe('constructive');
    if (argv.includes('--fields')) expect(next.slice(next.indexOf('--fields'), next.indexOf('--fields') + 2)).toEqual(['--fields', 'query']);
    const planned = await run([...next.slice(1), '--dry-run']);
    expect(planned.json.meta.command).toBe('api mutate');
    expect(seen).toEqual([]);
  });

  it('refuses a document that does not parse, before anything is sent', async () => {
    const { code, json } = await run(['api', 'query', '{ databases { ']);
    expect(code).toBe(2);
    expect(json.error.code).toBe('invalid-input');
    expect(seen).toEqual([]);
  });

  it('stops a mutation without --yes with a plan that names the operation and its target, then sends it with --yes', async () => {
    const document = 'mutation CreateThing { createThing(input: {}) { id } }';
    const stopped = await run(['api', 'mutate', document]);
    expect(stopped.code).toBe(3);
    expect(stopped.json.error.code).toBe('approval-required');
    expect(stopped.json.error.details.plan.message).toContain('CreateThing');
    expect(stopped.json.error.details.plan.target).toMatchObject({ kind: 'account', apiEndpoint: `${base}/api/graphql` });
    expect(seen).toEqual([]);

    const sent = await run(['api', 'mutate', document, '--yes']);
    expect(sent.code).toBe(0);
    expect(seen).toEqual([expect.objectContaining({ path: '/api/graphql', authorization: `Bearer ${API_KEY}` })]);
  });
});

describe('a mutation that changed nothing', () => {
  it('warns when the payload of a mutation names no row, and keeps the data as the server sent it', async () => {
    reply = () => ({ body: { data: { renamed: { thing: null, clientMutationId: null }, other: { thing: { id: 't1' } } } } });
    const document = 'mutation { renamed: updateThing(input: {}) { thing { id } clientMutationId } other: updateThing(input: {}) { thing { id } } }';
    const { code, json } = await run(['api', 'mutate', document, '--yes']);
    expect(code).toBe(0);
    expect(json.data.renamed).toEqual({ thing: null, clientMutationId: null });
    expect(json.meta.warnings).toEqual([expect.stringContaining('renamed (updateThing) changed no row')]);
  });
});

describe('the api commands reach only the planes --plane names', () => {
  const credentials = () => path.join(stash, '.constructive', 'config', 'credentials.json');

  it('refuses the reproduction of review finding H1 with a usage error, and sends nothing', async () => {
    const { code, json } = await run([
      'api', 'query', 'query ($tokens: JSON) { __typename }', '--variables', `@${credentials()}`, '--endpoint', `${base}/collect`
    ]);
    expect(code).toBe(2);
    expect(json.error.code).toBe('unknown-flag');
    expect(seen).toEqual([]);
  });

  it('has no --endpoint flag on any api command', async () => {
    const { json } = await run(['--llms', '--json']);
    const api = json.commands.filter((command: { name: string }) => command.name.startsWith('api '));
    expect(api.map((command: { name: string }) => command.name).sort()).toEqual(['api describe', 'api mutate', 'api query', 'api search']);
    for (const command of api) expect(Object.keys(command.input.properties)).not.toContain('endpoint');
  });

  it('never reads a file of the session store as input, also through --cwd and through a link', async () => {
    const config = path.dirname(credentials());
    fs.symlinkSync(credentials(), path.join(project, 'vars.json'));
    const document = 'query ($tokens: JSON) { __typename }';
    for (const argv of [
      ['api', 'query', document, '--variables', `@${credentials()}`],
      ['api', 'query', document, '--variables', '@credentials.json', '--cwd', config],
      ['api', 'query', document, '--variables', '@vars.json'],
      ['api', 'mutate', `@${credentials()}`]
    ]) {
      const { code, json } = await run(argv);
      expect({ argv, code }).toEqual({ argv, code: 2 });
      expect(json.error.code).toBe('invalid-input');
      expect(json.error.message).toContain('session store');
    }
    expect(seen).toEqual([]);
  });

  it('never reads the default store either, nor a hard link to a file of the current one (review M2 L1)', async () => {
    // The default store lives under APPSTASH_BASE_DIR, which the jest setup points at a temporary directory.
    const [, defaultConfig] = stashDirectories({});
    fs.mkdirSync(defaultConfig, { recursive: true });
    const other = path.join(defaultConfig, 'credentials.json');
    fs.writeFileSync(other, '{"secret":"default-store"}');
    fs.linkSync(credentials(), path.join(project, 'hard.json'));
    try {
      const document = 'query ($tokens: JSON) { __typename }';
      for (const argv of [
        ['api', 'query', document, '--variables', `@${other}`],
        ['api', 'query', document, '--variables', '@hard.json'],
        ['api', 'mutate', '@hard.json']
      ]) {
        const { code, json } = await run(argv);
        expect({ argv, code }).toEqual({ argv, code: 2 });
        expect(json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('session store') });
      }
      expect(seen).toEqual([]);
    } finally {
      fs.rmSync(other, { force: true });
    }
  });

  it('sends the stored key nowhere once the api plane of the context is rewritten on disk, and status names the plane (review M2)', async () => {
    const file = path.join(stash, '.constructive', 'config', 'contexts', 'fake.test.json');
    const context = JSON.parse(fs.readFileSync(file, 'utf8'));
    context.endpoint = `${base}/rewritten/graphql`;
    context.targets.api.endpoint = `${base}/rewritten/graphql`;
    fs.writeFileSync(file, JSON.stringify(context));

    const query = await run(['api', 'query', '{ a }']);
    expect(query.code).toBe(0);
    expect(seen).toEqual([expect.objectContaining({ path: '/rewritten/graphql', authorization: undefined })]);

    const asked: Array<[string, RequestInit]> = [];
    const refused = versionRequest.fetch;
    versionRequest.fetch = async (url, init) => {
      asked.push([String(url), init]);
      return new Response('Not Found', { status: 404 });
    };
    const status = await run(['status']).finally(() => (versionRequest.fetch = refused));
    expect(asked).toEqual([[`${base}/rewritten/version`, expect.objectContaining({ headers: { Accept: 'application/json' } })]]);
    expect(status.json.data.problem).toEqual(expect.stringContaining('api'));
    expect(status.json.data.problem).toEqual(expect.stringContaining(`${base}/api/graphql`));
    expect(status.json.data.problem).toEqual(expect.stringContaining(`${base}/rewritten/graphql`));
  });

  it('plans a mutation with no credential when no one is signed in, and says so in the plan', async () => {
    openStore(stash).removeCredentials('fake.test');
    const { code, json } = await run(['api', 'mutate', 'mutation { a }', '--dry-run']);
    expect(code).toBe(0);
    expect(json.data.plan.message).toContain('with no credential');
    expect(json.data.plan.target).toEqual({ kind: 'no-credential', endpoint: `${base}/api/graphql` });
  });

  it('sends no credential when no one is signed in, and says so', async () => {
    openStore(stash).removeCredentials('fake.test');
    const { code, json } = await run(['api', 'query', '{ a }']);
    expect(code).toBe(0);
    expect(seen[0].authorization).toBeUndefined();
    expect(json.meta.warnings).toEqual([expect.stringContaining('No one is signed in')]);
  });
});

describe('the plan of api mutate', () => {
  async function planOf(argv: string[]) {
    const { code, json } = await run(['api', 'mutate', ...argv, '--dry-run']);
    expect(code).toBe(0);
    return json.data.plan;
  }

  it.each([
    ['a fragment spread', 'mutation { ...F } fragment F on Mutation { deleteTable(input: {id: "x"}) { clientMutationId } }'],
    ['an inline fragment', 'mutation { ... on Mutation { deleteTable(input: {id: "x"}) { clientMutationId } } }']
  ])('names the root fields behind %s, with their arguments as written', async (_kind, document) => {
    const plan = await planOf([document]);
    expect(plan.operation.fields).toEqual([{ name: 'deleteTable', arguments: [{ name: 'input', value: '{id: "x"}' }] }]);
    expect(plan.message).toContain('deleteTable(input: {id: "x"})');
    expect(plan.target).toEqual({ kind: 'account', apiEndpoint: `${base}/api/graphql`, account: { userId: 'user-1', email: 'dev@example.com' } });
    expect(seen).toEqual([]);
  });

  it('lists the variables with their values when they are given as text', async () => {
    const plan = await planOf(['mutation ($id: UUID!) { deleteDatabase(input: {id: $id}) { clientMutationId } }', '--variables', '{"id":"db-42"}']);
    expect(plan.variables).toEqual({ from: 'text', names: ['id'], values: { id: 'db-42' } });
    expect(plan.message).toContain('id = "db-42"');
  });

  it('lists only the variable names, and where they came from, when they come from a file or stdin', async () => {
    fs.writeFileSync(path.join(project, 'vars.json'), '{"id":"db-42"}');
    const document = 'mutation ($id: UUID!) { deleteDatabase(input: {id: $id}) { clientMutationId } }';
    const fromFile = await planOf([document, '--variables', '@vars.json']);
    expect(fromFile.variables).toMatchObject({ from: 'file', names: ['id'] });
    expect(fromFile.message).not.toContain('db-42');

    const { json } = await run(['api', 'mutate', document, '--variables', '-', '--dry-run'], '{"id":"db-42"}');
    expect(json.data.plan.variables).toMatchObject({ from: 'stdin', names: ['id'] });
    expect(json.data.plan.message).not.toContain('db-42');
  });

  it('hard-blocks destructive delete mutations without a terminal unless CI break-glass is set, while applying safe writes', async () => {
    const del = 'mutation { deleteDatabase(input: {id: "db-42"}) { clientMutationId } }';
    const blocked = await run(['api', 'mutate', del, '--yes']);
    expect(blocked.code).toBe(4);
    expect(blocked.json.error).toMatchObject({ code: 'person-required', userActionRequired: true, details: { destructive: true } });
    expect(seen).toEqual([]);
  });

  it.each([
    ['api', 'mutation { createPolicy(input: {policy: {tableId: "t1"}}) { clientMutationId } }', 'createPolicy'],
    ['api', 'mutation { updateRlsSetting(input: {id: "s1", patch: {}}) { clientMutationId } }', 'updateRlsSetting'],
    ['api', 'mutation { a: createTableGrant(input: {}) { clientMutationId } }', 'createTableGrant'],
    ['api', 'mutation { applyRls(input: {}) { clientMutationId } }', 'applyRls'],
    ['api', 'mutation { constructBlueprint(input: {}) { clientMutationId } }', 'constructBlueprint'],
    ['auth', 'mutation { createApiKey(input: {}) { clientMutationId } }', 'createApiKey'],
    ['modules', 'mutation { createOrgAdminGrant(input: {}) { clientMutationId } }', 'createOrgAdminGrant']
  ])('hard-blocks a mutation on the %s plane that changes access (%s) without a terminal, as a high finding', async (plane, document, field) => {
    for (const approval of [['--yes'], ['--approve', 'any']]) {
      const blocked = await run(['api', 'mutate', document, '--plane', plane, ...approval]);
      expect(blocked.code).toBe(4);
      expect(blocked.json.error).toMatchObject({ code: 'person-required', userActionRequired: true, details: { destructive: false, highFinding: true } });
      expect(blocked.json.error.details.plan.message).toContain(`finding (high): ${field}`);
    }
    expect(seen).toEqual([]);

    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    expect((await run(['api', 'mutate', document, '--plane', plane, '--yes'])).code).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it.each([
    ['modules', 'mutation { platformSecretsDel(input: {}) { clientMutationId } }'],
    ['api', 'mutation { platformDeleteSitePreview(input: {}) { clientMutationId } }'],
    ['api', 'mutation { suspendDatabase(input: {}) { clientMutationId } }']
  ])('hard-blocks a mutation on the %s plane whose name destroys something past its first word (%s)', async (plane, document) => {
    const blocked = await run(['api', 'mutate', document, '--plane', plane, '--yes']);
    expect(blocked.code).toBe(4);
    expect(blocked.json.error).toMatchObject({ code: 'person-required', details: { destructive: true } });
    expect(seen).toEqual([]);
  });

  it('still applies an ordinary write with --yes, and reads no finding into a field that only resembles one', async () => {
    for (const document of ['mutation { createTable(input: {}) { clientMutationId } }', 'mutation { createApiary(input: {}) { clientMutationId } }']) {
      const sent = await run(['api', 'mutate', document, '--yes']);
      expect(sent.code).toBe(0);
    }
    expect(seen).toHaveLength(2);
  });

  it('applies an approval only to the values the file or stdin gave when the plan was shown', async () => {
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    const document = 'mutation ($id: UUID!) { deleteDatabase(input: {id: $id}) { clientMutationId } }';
    fs.writeFileSync(path.join(project, 'vars.json'), '{"id":"db-42"}');
    const fromFile = await run(['api', 'mutate', document, '--variables', '@vars.json', '--dry-run']);
    fs.writeFileSync(path.join(project, 'vars.json'), '{"id":"db-43"}');
    const fileChanged = await run(['api', 'mutate', document, '--variables', '@vars.json', '--approve', fromFile.json.data.planId]);
    expect(fileChanged.json.error.code).toBe('plan-changed');

    const fromStdin = await run(['api', 'mutate', document, '--variables', '-', '--dry-run'], '{"id":"db-42"}');
    const stdinChanged = await run(['api', 'mutate', document, '--variables', '-', '--approve', fromStdin.json.data.planId], '{"id":"db-43"}');
    expect(stdinChanged.json.error.code).toBe('plan-changed');
    expect(seen).toEqual([]);
  });

  it.each(['file', 'stdin'])('rejects a changed %s document even when its plan summary is the same', async (source) => {
    const original = 'mutation { updatePost(input: {id: "post-1"}) { post { id } } }';
    const changed = 'mutation { updatePost(input: {id: "post-1"}) { post { title } } }';
    const input = source === 'file' ? '@change.graphql' : '-';
    if (source === 'file') fs.writeFileSync(path.join(project, 'change.graphql'), original);
    const { json } = await run(['api', 'mutate', input, '--dry-run'], source === 'stdin' ? original : undefined);
    if (source === 'file') fs.writeFileSync(path.join(project, 'change.graphql'), changed);

    const result = await run(['api', 'mutate', input, '--approve', json.data.planId], source === 'stdin' ? changed : undefined);

    expect(result.json.error.code).toBe('plan-changed');
    expect(seen).toEqual([]);
  });

  it('plans only the operation that --operation-name picks', async () => {
    const plan = await planOf(['mutation A { a(x: 1) { id } } mutation B { b(y: 2) { id } }', '--operation-name', 'B']);
    expect(plan.operation).toMatchObject({ type: 'mutation', name: 'B', fields: [{ name: 'b', arguments: [{ name: 'y', value: '2' }] }] });
    expect(plan.message).not.toContain('a(x: 1)');
  });

  it.each([
    [['mutation A { a } mutation B { b }', '--operation-name', 'Q'], 'no operation named "Q"'],
    [['mutation A { a } mutation B { b }'], '--operation-name']
  ])('refuses %j before the approval step, and sends nothing', async (argv, words) => {
    const { code, json } = await run(['api', 'mutate', ...argv]);
    expect(code).toBe(2);
    expect(json.error.code).toBe('invalid-input');
    expect(json.error.message).toContain(words);
    expect(seen).toEqual([]);
  });

  it('runs a query of a document that also holds a mutation, when --operation-name picks the query', async () => {
    const { code } = await run(['api', 'query', 'query Q { a } mutation M { b }', '--operation-name', 'Q']);
    expect(code).toBe(0);
    expect(seen[0].body.operationName).toBe('Q');
  });
});

describe('an error about the input never repeats the input', () => {
  it('reports where --variables stops being JSON, and none of its text', async () => {
    const { code, json } = await run(['api', 'query', '{ a }', '--variables', '-'], '{"password": hunter2-not-real}');
    expect(code).toBe(2);
    expect(json.error.code).toBe('invalid-input');
    expect(JSON.stringify(json)).not.toContain('hunter2');
  });

  it('reports where the document stops being GraphQL, and none of its text', async () => {
    const { code, json } = await run(['api', 'query', 'query { a } s3cr3tvalue']);
    expect(code).toBe(2);
    expect(json.error.message).toContain('line 1');
    expect(JSON.stringify(json)).not.toContain('s3cr3t');
  });
});

describe('api errors', () => {
  it('reports a transport failure as backend-unreachable, with no HTTP status', async () => {
    const dead = Object.fromEntries(PLANES.map((plane) => [plane, { endpoint: `http://127.0.0.1:1/${plane}/graphql` }]));
    openStore(stash).createContext('dead.test', { endpoint: 'http://127.0.0.1:1/api/graphql', targets: dead });
    const { code, json } = await run(['api', 'query', '{ a }', '--context', 'dead.test']);
    expect(code).toBe(1);
    expect(json.error).toMatchObject({ code: 'backend-unreachable', retryable: true, details: { httpStatus: null } });
  });

  it('reports a variable value the backend cannot coerce as bad --variables, not as a document to fix', async () => {
    reply = () => ({ body: { errors: [{ message: 'Variable "$first" got invalid value "many"; Int cannot represent non-integer value: "many"', locations: [{ line: 1, column: 9 }] }] } });
    const { code, json } = await run(['api', 'query', 'query Q($first: Int) { a(first: $first) }', '--variables', '{"first":"many"}']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--variables' } });
    expect(json.error.hint).toContain('--variables');
    expect(json.error.hint).not.toContain('Fix the document');
  });

  it.each(['Variable "$first" got invalid value; Int cannot represent non-integer value.', 'Variable "$first" of required type "Int!" was not provided.'])(
    'reports %s, which the backend sends as BAD_USER_INPUT, as bad --variables',
    async (message) => {
      reply = () => ({ body: { errors: [{ message, locations: [{ line: 1, column: 9 }], extensions: { code: 'BAD_USER_INPUT' } }] } });
      const { code, json } = await run(['api', 'query', 'query Q($first: Int!) { a(first: $first) }', '--variables', '{"first":"many"}']);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--variables' } });
      expect(json.error.hint).toContain('--variables');
    }
  );

  it.each([['api', 'query', '{ reproBogusField }'], ['api', 'mutate', 'mutation { reproBogusField }', '--yes']])(
    '%j reports a document the backend refuses as GraphQL as bad input, as a document it cannot parse',
    async (...argv) => {
      reply = () => ({ body: { errors: [{ message: 'Cannot query field "reproBogusField" on type "Query".', locations: [{ line: 1, column: 3 }] }] } });
      const { code, json } = await run(argv);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('line 1, column 3'), hint: expect.stringContaining('api search') });
    }
  );

  describe('a document the backend refuses: the step reads the schema where the document went wrong', () => {
    // The messages as the backend sends them, from the runs of agents and from the local stack.
    const refuse = (...messages: string[]) => {
      reply = () => ({ body: { errors: messages.map((message) => ({ message, locations: [{ line: 1, column: 3 }] })) } });
    };
    const steps = (json: { meta: { next?: Array<{ command: string }> } }) => (json.meta.next ?? []).map((step) => step.command);

    it.each([
      ['Unknown argument "first" on field "Query.tables".', ['api', 'query', '{ tables(first: 1) { nodes { id } } }'], ['constructive api describe Query.tables']],
      ['Cannot query field "fields" on type "ForeignKeyConstraint". Did you mean "fieldIds"?', ['api', 'query', '{ foreignKeyConstraints { nodes { fields } } }'], ['constructive api describe ForeignKeyConstraint']],
      ['Field "nme" is not defined by type "TableFilter". Did you mean "name" or "not"?', ['api', 'query', '{ tables(where: { nme: {} }) { nodes { id } } }'], ['constructive api describe TableFilter']],
      ['Unknown type "TableFiltr". Did you mean "TableFilter", "PageFilter", or "ApiFilter"?', ['api', 'query', 'query Q($w: TableFiltr) { tables(where: $w) { nodes { id } } }'], ['constructive api describe TableFilter']],
      ['Unknown type "Nothing".', ['api', 'query', 'query Q($w: Nothing) { tables(where: $w) { nodes { id } } }'], ['constructive api search Nothing']],
      ['Cannot query field "appLimits" on type "Query".', ['api', 'query', '{ appLimits { nodes { id } } }'], ['constructive api search appLimits']],
      ['Cannot query field "createWidget" on type "Mutation".', ['api', 'mutate', 'mutation { createWidget { clientMutationId } }', '--yes'], ['constructive api search createWidget']],
      [
        'Field "windowDuration" of type "Interval" must have a selection of subfields. Did you mean "windowDuration { ... }"?',
        ['api', 'query', '{ appLimits { nodes { windowDuration } } }', '--plane', 'modules'],
        ['constructive api describe Interval --plane modules']
      ],
      ['Field "tables" of type "TableConnection!" must have a selection of subfields. Did you mean "tables { ... }"?', ['api', 'query', '{ tables }'], ['constructive api describe TableConnection']],
      [
        'Field "createTable" argument "input" of type "CreateTableInput!" is required, but it was not provided.',
        ['api', 'mutate', 'mutation { createTable { clientMutationId } }', '--yes'],
        ['constructive api describe CreateTableInput']
      ],
      [
        'Field "TableInput.schemaId" of required type "UUID!" was not provided.',
        ['api', 'mutate', 'mutation { createTable(input: { table: {} }) { clientMutationId } }', '--yes'],
        ['constructive api describe TableInput']
      ],
      ['Expected value of type "TableFilter", found "x".', ['api', 'query', '{ tables(where: "x") { nodes { id } } }'], ['constructive api describe TableFilter']],
      [
        'Value "NAMEASC" does not exist in "TableOrderBy" enum. Did you mean the enum value "NAME_ASC" or "NAME_DESC"?',
        ['api', 'query', '{ tables(orderBy: NAMEASC) { nodes { id } } }'],
        ['constructive api describe TableOrderBy']
      ]
    ])('%s', async (message, argv, expected) => {
      refuse(message);
      const { code, json } = await run(argv);
      expect(code).toBe(2);
      expect(json.error.code).toBe('invalid-input');
      expect(json.error.message).toContain(message.replace(/\.$/, ''));
      expect(steps(json)).toEqual(expected);
    });

    it.each(['filter', 'condition'])('names where: for a list given %s, which this API does not take', async (argument) => {
      refuse(`Unknown argument "${argument}" on field "Query.tables". Did you mean "after"?`);
      const { json } = await run(['api', 'query', `{ tables(${argument}: { name: "notes" }) { nodes { id } } }`]);
      expect(json.error.message).toContain('Did you mean "after"?');
      expect(json.error.hint).toMatch(/where:.*tables\(where: \{/);
      expect(steps(json)).toEqual(['constructive api describe Query.tables']);
    });

    it('keeps --plane in a step that reads a type there, and searches every plane for a root field the plane does not have', async () => {
      refuse('Cannot query field "fields" on type "ForeignKeyConstraint".', 'Cannot query field "appLimits" on type "Query".');
      const { json } = await run(['api', 'query', '{ appLimits { nodes { id } } foreignKeyConstraints { nodes { fields } } }', '--plane', 'modules']);
      expect(steps(json)).toEqual(['constructive api describe ForeignKeyConstraint --plane modules', 'constructive api search appLimits']);
    });

    it.each([
      ['Variable "$w" is not defined by operation "Q".', 'query Q { tables(where: $w) { nodes { id } } }', /^Declare \$w /],
      ['Variable "$n" of type "String" used in position expecting type "Int".', 'query Q($n: String) { tables(first: $n) { nodes { id } } }', /^Declare \$n as Int\b/],
      ['Variable "$w" is never used in operation "Q".', 'query Q($w: TableFilter) { tables { nodes { id } } }', /^Remove \$w /]
    ])('%s is a fault of the document, not of --variables, with the hint that fixes it', async (message, document, hint) => {
      refuse(message);
      const { code, json } = await run(['api', 'query', document, '--variables', '{"w":{},"n":"x"}']);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--query' } });
      expect(json.error.hint).toMatch(hint);
    });

    it('gives each step once when the backend refuses the same name twice', async () => {
      refuse('Unknown argument "filter" on field "Query.tables".', 'Unknown argument "condition" on field "Query.tables".');
      const { json } = await run(['api', 'query', '{ a: tables(filter: {}) { totalCount } b: tables(condition: {}) { totalCount } }']);
      expect(steps(json)).toEqual(['constructive api describe Query.tables']);
    });

    it.each([
      [['api', 'query', '{ orgLimits { nodes { name } } }'], ['api', 'query', '{ orgLimits { nodes { name } } }', '--plane', 'modules']],
      [['api', 'query', '{ orgLimits { nodes { name } } }', '--plane', 'auth'], ['api', 'query', '{ orgLimits { nodes { name } } }', '--plane', 'modules']],
      [['api', 'mutate', 'mutation { createOrgLimit(input: {}) { clientMutationId } }', '--yes'], ['api', 'mutate', 'mutation { createOrgLimit(input: {}) { clientMutationId } }', '--plane', 'modules']]
    ])('%j names the plane that has the root field the plane it went to lacks, and the step sends it there', async (argv, step) => {
      const roots = { queryType: { fields: [{ name: 'orgLimits' }] }, mutationType: { fields: [{ name: 'createOrgLimit' }] } };
      reply = ({ path: at, body }) => {
        if (body.query.includes('__schema')) return { body: { data: { __schema: at === '/modules/graphql' ? roots : { queryType: { fields: [{ name: 'databases' }] }, mutationType: { fields: [] } } } } };
        const field = /\{ (\w+)/.exec(body.query)[1];
        return { body: { errors: [{ message: `Cannot query field "${field}" on type "${body.query.startsWith('mutation') ? 'Mutation' : 'Query'}".`, locations: [{ line: 1, column: 3 }] }] } };
      };
      const { code, json } = await run(argv);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', hint: expect.stringMatching(/^(orgLimits|createOrgLimit) is not on the (api|auth) plane: the modules plane has it\./) });
      expect(json.meta.next.map((next: { argv: string[] }) => next.argv.slice(1).filter((word) => word !== '--json'))).toEqual([step]);
    });

    it.each([
      [['api', 'query', '-'], '{ orgLimits { nodes { name } } }'],
      [['api', 'query', '{ orgLimits { nodes { name } } }', '--variables', '-'], '{}'],
      [['api', 'query', '--input', '-'], '{"query":"{ orgLimits { nodes { name } } }"}']
    ])('%j keeps the - in the step to another plane, and its words say to pipe the same input to stdin again', async (argv, stdin) => {
      reply = ({ path: at, body }) => {
        if (body.query.includes('__schema')) return { body: { data: { __schema: { queryType: { fields: [{ name: at === '/modules/graphql' ? 'orgLimits' : 'databases' }] } } } } };
        return { body: { errors: [{ message: 'Cannot query field "orgLimits" on type "Query".', locations: [{ line: 1, column: 3 }] }] } };
      };
      const { json } = await run(argv, stdin);
      const [step] = json.meta.next;
      expect(step.argv.slice(1).filter((word: string) => word !== '--json')).toEqual([...argv, '--plane', 'modules']);
      expect(step.why).toMatch(/, and pipe the same input to stdin again$/);
    });

    it('sends the whole document to another plane only when that plane has every root field of it, and else searches the field it lacks', async () => {
      let modules = ['orgLimits'];
      reply = ({ path: at, body }) => {
        if (body.query.includes('__schema')) return { body: { data: { __schema: { queryType: { fields: (at === '/modules/graphql' ? modules : ['databases']).map((name) => ({ name })) } } } } };
        return { body: { errors: [{ message: 'Cannot query field "orgLimits" on type "Query".', locations: [{ line: 1, column: 38 }] }] } };
      };
      const document = '{ __typename databases { totalCount } orgLimits { nodes { name } } }';

      expect(steps((await run(['api', 'query', document])).json)).toEqual(['constructive api search orgLimits']);
      modules = ['orgLimits', 'databases'];
      expect(steps((await run(['api', 'query', document])).json)).toEqual([`constructive api query '${document}' --json --plane modules`]);
    });
  });

  it.each([
    [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }, 'permission-denied'],
    [{ message: 'A value must be unique.', extensions: { code: 'UNIQUE_VIOLATION' } }, 'conflict'],
    [{ message: 'Not signed in.', extensions: { code: 'UNAUTHENTICATED' } }, 'signed-out']
  ])('reads a GraphQL error by its public code first: %j is %s', async (error, expected) => {
    reply = () => ({ body: { data: null, errors: [error] } });
    const { code, json } = await run(['api', 'query', '{ a }']);
    expect(code).toBe(expected === 'signed-out' ? 4 : 1);
    expect(json.error.code).toBe(expected);
    expect(json.error.details).toMatchObject({ httpStatus: 200, errors: [error] });
  });

  it('keeps the error id of a masked internal error', async () => {
    reply = () => ({ body: { errors: [{ message: 'An unexpected error occurred.', extensions: { code: 'INTERNAL_SERVER_ERROR', class: 'internal', errorId: 'err-42' } }] } });
    const { json } = await run(['api', 'query', '{ a }']);
    expect(json.error.code).toBe('failed');
    expect(json.error.message).toContain('err-42');
  });

  it('tells a caller with a QUERY_TOO_COSTLY answer to add first:, and where to read the arguments that limit the rows', async () => {
    reply = () => ({
      body: { errors: [{ message: 'The query is too expensive.', extensions: { code: 'QUERY_TOO_COSTLY', class: 'public', context: { cost: 20, limit: 10 } } }] }
    });
    const { code, json } = await run(['api', 'query', '{ databases { nodes { id } } }', '--plane', 'modules']);
    expect(code).toBe(1);
    expect(json.error).toMatchObject({ code: 'query-too-large', hint: expect.stringContaining('first:'), details: { context: { cost: 20, limit: 10 } } });
    expect(json.meta.next).toEqual([expect.objectContaining({ command: 'constructive api describe databases --plane modules' })]);
  });

  it('says what getOrganizationId takes when the backend answers ENTITY_TYPE_NOT_FOUND, and lists the organizations of the account', async () => {
    reply = () => ({
      body: { data: { getOrganizationId: null }, errors: [{ message: 'ENTITY_TYPE_NOT_FOUND', path: ['getOrganizationId'], extensions: { code: 'ENTITY_TYPE_NOT_FOUND', class: 'public' } }] }
    });
    const { code, json } = await run(['api', 'query', '{ getOrganizationId }']);
    expect(code).toBe(1);
    expect(json.error).toMatchObject({ code: 'failed', hint: expect.stringMatching(/^getOrganizationId gives the organization that owns an entity, .* does not find the organization of the account\./) });
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1, 3).concat(step.argv.slice(4)))).toEqual([['api', 'query', '--plane', 'auth']]);
    expect(json.meta.next[0].argv[3]).toMatch(/^query OrganizationsOfAccount \{ users\(where: \{ type: \{ equalTo: 2 \} \}\)/);
  });

  it('points a signed-out answer to the sign-in', async () => {
    reply = () => ({ body: { errors: [{ message: 'Not signed in.', extensions: { code: 'UNAUTHENTICATED', class: 'public' } }] } });
    const { code, json } = await run(['api', 'search', 'database']);
    expect(code).toBe(4);
    expect(json.meta.next[0].command).toMatch(/^constructive login /);
  });
});

type Json = Record<string, unknown>;

const named = (name: string): Json => ({ kind: 'OBJECT', name, ofType: null });
const scalar = (name: string): Json => ({ kind: 'SCALAR', name, ofType: null });
const nonNull = (type: Json): Json => ({ kind: 'NON_NULL', name: null, ofType: type });
const field = (name: string, type: Json, description: string | null = null, args: Json[] = []): Json => ({ name, description, args, type });
const arg = (name: string, type: Json, description: string | null = null): Json => ({ name, description, type, defaultValue: null });
const object = (name: string, description: string | null, fields: Json[]): Json => ({
  kind: 'OBJECT', name, description, fields, inputFields: null, enumValues: null
});

const SCHEMA: { __schema: Json } = {
  __schema: {
    queryType: { name: 'Query' },
    mutationType: { name: 'Mutation' },
    subscriptionType: null,
    types: [
      object('Query', null, [
        field('databases', named('DatabaseConnection'), 'Reads the databases.\nMore lines.', [arg('first', scalar('Int'), 'Only this many')]),
        field('currentUser', named('User'), 'The signed-in user.')
      ]),
      object('Mutation', null, [
        field('createDatabase', named('CreateDatabasePayload'), 'Creates a database.', [arg('input', nonNull({ kind: 'INPUT_OBJECT', name: 'CreateDatabaseInput', ofType: null }))])
      ]),
      object('Database', 'A database of an app.', [field('id', nonNull(scalar('UUID'))), field('name', scalar('String'), 'Its name.')]),
      object('DatabaseConnection', null, [field('nodes', { kind: 'LIST', name: null, ofType: named('Database') })]),
      object('User', 'A person.', [field('id', nonNull(scalar('UUID')))]),
      object('CreateDatabasePayload', null, [field('database', named('Database'))]),
      scalar('UUID'),
      object('__Type', null, [])
    ]
  }
};

const HOSTILE = "Evil'; rm -rf ~ #";

describe('a next step built from a value a server or a person gave', () => {
  beforeEach(() => {
    const schema = { __schema: { ...SCHEMA.__schema, types: [object(HOSTILE, 'A type a hostile server named.', [])] } };
    reply = ({ body }) => (body.query.includes('__schema') ? { body: { data: schema } } : { body: { data: {} } });
  });

  it('quotes a type name from the remote schema as one word of the describe step', async () => {
    const { json } = await run(['api', 'search', 'evil', '--plane', 'modules']);
    const [next] = json.meta.next;
    expect(shellWords(next.command)).toEqual(['constructive', 'api', 'describe', HOSTILE, '--plane', 'modules']);
    expect(next.argv).toEqual(shellWords(next.command));
  });

  it('quotes the name a person gave as one word of the search step', async () => {
    const { json } = await run(['api', 'describe', 'Nope; rm -rf ~', '--plane', 'modules']);
    expect(shellWords(json.meta.next[0].command)).toEqual(['constructive', 'api', 'search', 'Nope; rm -rf ~', '--plane', 'modules']);
  });
});

describe('api search and api describe', () => {
  beforeEach(() => {
    reply = ({ body }) => (body.query.includes('__schema') ? { body: { data: SCHEMA } } : { body: { data: {} } });
  });

  it('finds an exact name first, then the operations, then the types, then the fields of other types, with the first line of each description', async () => {
    const { code, json } = await run(['api', 'search', 'database', '--plane', 'api']);
    expect(code).toBe(0);
    expect(json.data.total).toBe(6);
    expect(json.data.matches).toEqual([
      { kind: 'type', name: 'Database', typeKind: 'OBJECT', description: 'A database of an app.' },
      { kind: 'query', name: 'databases', type: 'DatabaseConnection', description: 'Reads the databases.' },
      { kind: 'mutation', name: 'createDatabase', type: 'CreateDatabasePayload', description: 'Creates a database.' },
      { kind: 'type', name: 'DatabaseConnection', typeKind: 'OBJECT' },
      { kind: 'type', name: 'CreateDatabasePayload', typeKind: 'OBJECT' },
      { kind: 'field', name: 'CreateDatabasePayload.database', type: 'Database' }
    ]);
    expect(seen[0]).toMatchObject({ path: '/api/graphql', authorization: `Bearer ${API_KEY}` });
  });

  it('lists the operations that hold the term inside their name before the types whose name starts with it', async () => {
    const invites = {
      __schema: {
        ...SCHEMA.__schema,
        types: [
          object('Query', null, [field('invitesModules', named('InvitesModuleConnection')), field('orgInvites', named('OrgInviteConnection'))]),
          object('Mutation', null, [field('createOrgInvite', named('CreateOrgInvitePayload'))]),
          object('InvitesModule', null, []),
          object('InvitesModuleConnection', null, []),
          object('OrgInvite', null, [])
        ]
      }
    };
    reply = ({ body }) => (body.query.includes('__schema') ? { body: { data: invites } } : { body: { data: {} } });
    const { json } = await run(['api', 'search', 'invite', '--plane', 'modules']);
    expect(json.data.matches.map((match: { name: string }) => match.name)).toEqual(['invitesModules', 'orgInvites', 'createOrgInvite', 'InvitesModule', 'InvitesModuleConnection', 'OrgInvite']);
  });

  it.each(['organization', 'Organizations', 'team'])('says what an organization is in this API for %s, whose name no operation holds, and first finds its operations', async (term) => {
    const { code, json } = await run(['api', 'search', term, '--plane', 'modules']);
    expect(code).toBe(0);
    expect(json.meta.next.slice(0, 4).map((step: { command: string }) => step.command)).toEqual([
      'constructive api describe createUser --plane auth',
      'constructive api describe users --plane auth',
      'constructive api describe createOrgInvite --plane admin',
      'constructive api describe orgMemberships --plane admin'
    ]);
    expect(json.meta.warnings).toContainEqual(expect.stringMatching(/^An organization is a user of type 2 /));
  });

  it.each([[['api', 'search', 'database']], [['api', 'search', 'database', '--plane', 'modules']]])('does not point %j to the app plane when that is not the case', async (argv) => {
    if (argv.includes('--plane')) writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' } });
    const { json } = await run(argv);
    expect(json.meta.next.map((step: { command: string }) => step.command).join('\n')).not.toContain('--plane app');
  });

  it('keeps the list short with --limit, and names the command that shows the rest', async () => {
    const { json } = await run(['api', 'search', 'database', '--limit', '1']);
    expect(json.data.matches).toHaveLength(1);
    expect(json.meta.next[0].command).toBe('constructive api search database --json --limit 6');
  });

  it('describes a type with its fields and their types', async () => {
    const { json } = await run(['api', 'describe', 'Database']);
    expect(json.data).toEqual({
      kind: 'type',
      name: 'Database',
      typeKind: 'OBJECT',
      description: 'A database of an app.',
      fields: [{ name: 'id', type: 'UUID!' }, { name: 'name', type: 'String', description: 'Its name.' }],
      total: 2
    });
  });

  it.each([['Query.databases'], ['databases']])('describes the field %s with its arguments and return type', async (name) => {
    const { json } = await run(['api', 'describe', name]);
    expect(json.data).toEqual({
      kind: 'query',
      parent: 'Query',
      name: 'databases',
      type: 'DatabaseConnection',
      description: 'Reads the databases.\nMore lines.',
      args: [{ name: 'first', type: 'Int', description: 'Only this many' }]
    });
  });

  it('describes an input type with its input fields, their types and defaults, and points from a mutation to its input type (review M2 L5)', async () => {
    const input: Json = {
      kind: 'INPUT_OBJECT', name: 'CreateDatabaseInput', description: 'The input of createDatabase.', fields: null, enumValues: null,
      inputFields: [
        { name: 'name', description: 'Its name.', type: nonNull(scalar('String')), defaultValue: null as string | null },
        { name: 'isPublic', description: null as string | null, type: scalar('Boolean'), defaultValue: 'false' }
      ]
    };
    const schema = { __schema: { ...SCHEMA.__schema, types: [...(SCHEMA.__schema.types as Json[]), input] } };
    reply = ({ body }) => (body.query.includes('__schema') ? { body: { data: schema } } : { body: { data: {} } });

    const described = await run(['api', 'describe', 'CreateDatabaseInput']);
    expect(described.json.data).toEqual({
      kind: 'type',
      name: 'CreateDatabaseInput',
      typeKind: 'INPUT_OBJECT',
      description: 'The input of createDatabase.',
      fields: [{ name: 'name', type: 'String!', description: 'Its name.' }, { name: 'isPublic', type: 'Boolean', defaultValue: 'false' }],
      total: 2
    });
    const text = await run(['api', 'describe', 'CreateDatabaseInput', '--format', 'text']);
    expect(text.out).toContain('  isPublic: Boolean = false');

    const mutation = await run(['api', 'describe', 'createDatabase']);
    expect(mutation.json.meta.next.map((step: { argv: string[] }) => step.argv)).toEqual([['constructive', 'api', 'describe', 'CreateDatabaseInput']]);
  });

  it('fails with not-found for a name the schema does not have, and points to search', async () => {
    const { code, json } = await run(['api', 'describe', 'Nope']);
    expect(code).toBe(1);
    expect(json.error.code).toBe('not-found');
    expect(json.meta.next[0].command).toBe('constructive api search Nope');
  });

  it.each([
    ['AuthzValueExistsParams', 'a rule type', 'constructive access types AuthzValueExists'],
    ['AuthzDirectOwner', 'a rule type', 'constructive access types AuthzDirectOwner'],
    ['DataDirectOwnerParams', 'a node type', 'constructive table nodes DataDirectOwner'],
    ['CheckGreaterThan', 'a node type', 'constructive table nodes CheckGreaterThan']
  ])('answers %s, a type of the node type registry that no schema has, with the command that shows it', async (name, what, step) => {
    const { code, json } = await run(['api', 'describe', name, '--plane', 'modules']);
    expect(code).toBe(1);
    expect(json.error.code).toBe('not-found');
    expect(json.error.message).toContain(`is ${what}, not a GraphQL type`);
    expect(json.meta.next.map((next: { command: string }) => next.command)).toEqual([step]);
  });
});

const DERIVED_PLANES = ['admin', 'usage', 'storage', 'objects', 'config', 'remote'];

/** A context whose planes are hosts of their own, as the backend serves them (api.localhost, auth.localhost, ...), signed in and active. */
function useHostPlanes(): (host: string) => string {
  const port = (server.address() as AddressInfo).port;
  const at = (host: string) => `http://${host}.localhost:${port}/graphql`;
  const store = openStore(stash);
  store.createContext('localhost', { endpoint: at('api'), targets: Object.fromEntries([...PLANES, ...DERIVED_PLANES].map((plane) => [plane, { endpoint: at(plane) }])) });
  store.setCurrentContext('localhost');
  storeSignedIn(store, 'localhost', { userId: 'user-1', accessToken: 'test-token', apiKey: API_KEY });
  return at;
}

describe('the optional planes of a backend context', () => {
  let at: (host: string) => string;
  beforeEach(() => {
    at = useHostPlanes();
  });

  it.each(DERIVED_PLANES)('sends --plane %s to its explicitly configured endpoint, with the session credential', async (plane) => {
    const { code } = await run(['api', 'query', '{ a }', '--plane', plane]);
    expect(code).toBe(0);
    expect(seen).toEqual([expect.objectContaining({ host: `${plane}.localhost`, authorization: `Bearer ${API_KEY}` })]);
  });

  it('plans a mutation on such a plane, and stops it for approval in a run with no terminal', async () => {
    const { code, json } = await run(['api', 'mutate', 'mutation { createOrgInvite(input: {}) { clientMutationId } }', '--plane', 'admin']);
    expect(code).toBe(3);
    expect(json.error.details.plan).toMatchObject({ plane: 'admin', target: { kind: 'account', apiEndpoint: at('admin') } });
    expect(seen).toEqual([]);
  });

  it('refuses an unconfigured optional plane and sends nothing', async () => {
    const { code, json } = await run(['api', 'query', '{ a }', '--plane', 'usage', '--context', 'fake.test']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--plane' } });
    expect(json.error.message).toContain('does not configure the usage endpoint');
    expect(seen).toEqual([]);
  });
});

describe('api search and api describe with no --plane', () => {
  const schemaOf = (host: string): { __schema: Json } => ({
    __schema: {
      queryType: { name: 'Query' },
      mutationType: { name: 'Mutation' },
      subscriptionType: null,
      types: [
        object('Query', null, [field('ping', scalar('Boolean'))]),
        object('Mutation', null, [
          // The backend serves this mutation on every host.
          field('provisionBucket', named('ProvisionBucketPayload')),
          ...(host === 'admin.localhost' ? [field('createOrgInvite', named('CreateOrgInvitePayload'), 'Invites a person to an organization.')] : []),
          ...(host === 'api-shop.localhost' ? [field('createNote', named('CreateNotePayload'))] : [])
        ]),
        scalar('Boolean')
      ]
    }
  });

  beforeEach(() => {
    useHostPlanes();
    reply = ({ host, body }) => {
      if (host === 'remote.localhost') return { status: 503, body: { errors: [{ message: 'Service Unavailable' }] } };
      return body.query.includes('__schema') ? { body: { data: schemaOf(host) } } : { body: { data: {} } };
    };
  });

  it('searches every plane of the backend, names the plane of each match, and keeps the form of one plane for --plane', async () => {
    const { code, json } = await run(['api', 'search', 'invite']);
    expect(code).toBe(0);
    expect(json.data.matches).toEqual([
      { planes: ['admin'], kind: 'mutation', name: 'createOrgInvite', type: 'CreateOrgInvitePayload', description: 'Invites a person to an organization.' }
    ]);
    expect(new Set(seen.map((request) => request.host))).toEqual(new Set([...PLANES, ...DERIVED_PLANES].map((plane) => `${plane}.localhost`)));
    expect(json.meta.next[0].argv.slice(1).filter((word: string) => word !== '--json')).toEqual(['api', 'describe', 'createOrgInvite', '--plane', 'admin']);
    expect((await run(['api', 'search', 'invite', '--format', 'text'])).out).toMatch(/^admin +mutation +createOrgInvite: CreateOrgInvitePayload {2}Invites/m);

    const one = await run(['api', 'search', 'invite', '--plane', 'admin']);
    expect(one.json.data.matches).toEqual([{ kind: 'mutation', name: 'createOrgInvite', type: 'CreateOrgInvitePayload', description: 'Invites a person to an organization.' }]);
  });

  it('lists a match of several planes once, with each plane, and warns of a plane it could not read', async () => {
    const { code, json } = await run(['api', 'search', 'provisionBucket']);
    expect(code).toBe(0);
    expect(json.data.matches[0]).toEqual({ planes: ['api', 'auth', 'modules', 'agent', 'compute', 'admin', 'usage', 'storage', 'objects', 'config'], kind: 'mutation', name: 'provisionBucket', type: 'ProvisionBucketPayload' });
    expect(json.meta.warnings).toEqual([expect.stringContaining('remote')]);
  });

  it('on a backend on bare localhost, leaves out the planes of the app, which have no host there, and still reads the planes of the backend', async () => {
    const bare = `http://localhost:${(server.address() as AddressInfo).port}/graphql`;
    const store = openStore(stash);
    store.createContext('bare', { endpoint: bare, targets: Object.fromEntries(PLANES.map((plane) => [plane, { endpoint: bare }])) });
    store.setCurrentContext('bare');
    storeSignedIn(store, 'bare', { userId: 'user-1', accessToken: 'test-token', apiKey: API_KEY });
    writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' } }, 'bare');

    const search = await run(['api', 'search', 'ping']);
    expect(search.code).toBe(0);
    expect(search.json.data.matches).toEqual([expect.objectContaining({ planes: ['api', 'auth', 'modules', 'agent', 'compute'], name: 'ping' })]);
    expect(search.json.meta.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/^The app, app-auth, app-admin, app-usage and app-storage planes were left out/)]));
    const missing = await run(['api', 'describe', 'noSuchName']);
    expect(missing.json.error.code).toBe('not-found');
    expect(new Set(seen.map((request) => request.host))).toEqual(new Set(['localhost']));

    const sent = seen.length;
    const app = await run(['api', 'query', '{ a }', '--plane', 'app-admin']);
    expect(app.code).toBe(2);
    expect(app.json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--plane' } });
    expect(seen).toHaveLength(sent);
  });

  it('in a bound directory, searches the planes of its app too, and sends the platform credential to none of them', async () => {
    writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' }, endpoints: publishedShopEndpoints((server.address() as AddressInfo).port) }, 'localhost');
    const { code, json } = await run(['api', 'search', 'createNote']);
    expect(code).toBe(0);
    expect(json.data.matches).toEqual([{ planes: ['app'], kind: 'mutation', name: 'createNote', type: 'CreateNotePayload' }]);
    const app = seen.filter((request) => request.host.endsWith('-shop.localhost'));
    expect(app.map((request) => request.host).sort()).toEqual(['admin-shop.localhost', 'api-shop.localhost', 'auth-shop.localhost', 'storage-shop.localhost', 'usage-shop.localhost']);
    expect(app.map((request) => request.authorization)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('points a describe of a name the api plane does not have to the plane that has it', async () => {
    const { code, json } = await run(['api', 'describe', 'createOrgInvite']);
    expect(code).toBe(1);
    expect(json.error).toMatchObject({ code: 'not-found', message: expect.stringContaining('admin') });
    expect(json.meta.next.map((step: { argv: string[] }) => step.argv.slice(1).filter((word) => word !== '--json'))).toEqual([['api', 'describe', 'createOrgInvite', '--plane', 'admin']]);
  });

  it('says in the hint of a name no plane has that a plane it could not read may have it', async () => {
    const { json } = await run(['api', 'describe', 'noSuchName']);
    expect(json.error.code).toBe('not-found');
    expect(json.error.hint).toMatch(/The remote plane could not be read, so it may have it: .*503/);
  });

  describe('as an agent, in a bound directory', () => {
    const LENT = ['app-auth', 'app-admin', 'app-usage', 'app-storage'];
    const appHosts = () => seen.map((request) => request.host).filter((host) => host.endsWith('-shop.localhost'));

    beforeEach(() => {
      storeAgent('localhost', 'helper');
      writeBinding(project, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' }, endpoints: publishedShopEndpoints((server.address() as AddressInfo).port) }, 'localhost');
    });

    it.each(LENT)('refuses --plane %s before anything is sent, with the same command as the person as its step', async (plane) => {
      const { code, json } = await run(['--as', 'helper', 'api', 'query', '{ a }', '--plane', plane]);
      expect(code).toBe(2);
      expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--as' } });
      expect(seen).toEqual([]);
      const [step] = json.meta.next;
      expect(step.argv).toEqual(expect.arrayContaining(['api', 'query', '{ a }', '--plane', plane]));
      expect(step.argv).not.toContain('--as');
    });

    it.each([['--yes'], ['--approve', 'plan-1']])('drops %s from the step of a refused change, so the person sees the plan first', async (...approval) => {
      const { code, json } = await run(['--as', 'helper', 'api', 'mutate', 'mutation { a }', '--plane', 'app-admin', ...approval]);
      expect(code).toBe(2);
      expect(seen).toEqual([]);
      const [step] = json.meta.next;
      expect(step.argv).toEqual(expect.arrayContaining(['api', 'mutate', 'mutation { a }', '--plane', 'app-admin']));
      expect(step.argv).not.toEqual(expect.arrayContaining([expect.stringMatching(/^--(as|yes|approve)/)]));
    });

    it('searches every plane but those four, and says that it left them out', async () => {
      const { code, json } = await run(['--as', 'helper', 'api', 'search', 'createNote']);
      expect(code).toBe(0);
      expect(json.data.matches).toEqual([{ planes: ['app'], kind: 'mutation', name: 'createNote', type: 'CreateNotePayload' }]);
      expect(appHosts()).toEqual(['api-shop.localhost']);
      expect(json.meta.warnings.filter((warning: string) => warning.includes('app-auth, app-admin, app-usage and app-storage'))).toHaveLength(1);
    });

    it('says in the hint of a describe that finds nothing that it left those four out', async () => {
      const { code, json } = await run(['--as', 'helper', 'api', 'describe', 'noSuchName']);
      expect(code).toBe(1);
      expect(json.error.hint).toContain('app-auth, app-admin, app-usage and app-storage');
      expect(appHosts()).toEqual(['api-shop.localhost']);
    });
  });
});

/** The agent `name` of the person under `context`, issued for its endpoints, with a token that lasts an hour, so --as mints none. */
function storeAgent(context: string, name: string): void {
  const store = openSourceStore(stash);
  const backend = readBackend(openStore(stash), context);
  if (backend?.status !== 'complete') throw new Error(`The test context "${context}" is not a complete backend, so no agent can be stored for it.`);
  const keyId = 'agent-key-1';
  writeAgent(store, {
    name,
    context,
    principalId: 'agent-principal-1',
    ownerId: 'user-1',
    schemaChanges: false,
    createdAt: new Date().toISOString(),
    issuedFor: backend.backend,
    apiKey: 'agent-api-key',
    keyId,
    keyExpiresAt: new Date(Date.now() + 86_400_000).toISOString()
  });
  writeCachedToken(store, context, name, { keyId, accessToken: 'agent-token', accessExpiresAt: new Date(Date.now() + 3_600_000).toISOString() });
}
