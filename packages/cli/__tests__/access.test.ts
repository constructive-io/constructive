import type { CommandContext, NextStep, NextWord } from '@agentic-kit/command';
import { type AccessFinding, AuthzTypeZod, type ExplainedTable } from '@agentic-kit/db-tools';
import { OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import { allNodeTypes } from 'node-type-registry';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { accessEntries, explainNext } from '../src/commands/access';
import { jsonArgv } from '../test-utils/argv';
import { commandContext } from '../test-utils/command-context';

let stash: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  env = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
  for (const name of OVERRIDE_ENV_VARS) delete env[name];
});

afterEach(() => fs.rmSync(stash, { recursive: true, force: true }));

async function run(argv: string[]) {
  let out = '';
  const stdout = new Writable({ write(chunk, _encoding, done) { out += chunk; done(); } });
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin: new PassThrough(), stdout, stderr: new PassThrough(), env, cwd: stash });
  return { code, out, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

const ctx = {
  next: (list: readonly NextWord[], why: string): NextStep => {
    const argv = ['constructive', ...list.map((word) => (typeof word === 'string' ? word : `<${word.placeholder}>`))];
    return { command: argv.join(' '), argv, why };
  }
} as unknown as CommandContext;

describe('access types', () => {
  const authz = allNodeTypes.filter((node) => node.category === 'authz');

  it('lists every rule type of the registry as a table: its name, whether it can go onto an existing table, and its summary', async () => {
    const { code, json } = await run(['access', 'types']);
    expect(code).toBe(0);
    expect(json.data.types.map((type: { name: string }) => type.name)).toEqual(AuthzTypeZod.options);

    const lines = (await run(['access', 'types', '--format', 'text'])).out.split('\n');
    expect(lines[0]).toMatch(/^TYPE +ONTO AN EXISTING TABLE +WHO IT LETS IN$/);
    expect(lines).toContainEqual(expect.stringMatching(/^AuthzAllowAll +yes +\S/));
    expect(lines).toContainEqual(expect.stringMatching(/^AuthzEntityMembership +yes, a Data node adds its columns +\S/));
    expect(lines).toContainEqual(expect.stringMatching(/^AuthzDatabaseClaim +no, add the columns it reads first +\S/));
  });

  it('ends the list with how to let people in whether they are signed in or not', async () => {
    const lines = (await run(['access', 'types', '--format', 'text'])).out.trimEnd().split('\n');
    expect(lines.at(-1)).toBe(
      'Signed in or not: give one rule with "policy_role": "anonymous", and for the signed-in the same check inside an AuthzComposite, ' +
        'such as {"$type": "AuthzComposite", "privileges": ["select"], "data": {"AuthzAllowAll": {}}}; a table keeps only one rule of a type with the same data.'
    );
  });

  it('gives the risks of each rule type in the list, in its JSON and under its row of the text', async () => {
    const node = authz.find((entry) => entry.name === 'AuthzAppMemberOwner');
    const { json } = await run(['access', 'types']);
    expect(json.data.types.find((type: { name: string }) => type.name === 'AuthzAppMemberOwner').risks).toEqual(node.risks);

    const lines = (await run(['access', 'types', '--format', 'text'])).out.split('\n');
    const row = lines.findIndex((line) => line.startsWith('AuthzAppMemberOwner '));
    expect(lines.slice(row + 1, row + 1 + node.risks.length)).toEqual(node.risks.map((risk) => `  risk: ${risk}`));
  });

  it('shows one rule type as its words, then its parameters with type, default and whether required, then the columns it needs', async () => {
    const node = authz.find((entry) => entry.name === 'AuthzMemberOwner');
    const { code, out } = await run(['access', 'types', 'AuthzMemberOwner', '--format', 'text']);
    expect(code).toBe(0);
    const lines = out.split('\n');
    expect(lines[0]).toBe('AuthzMemberOwner');
    expect(lines[1]).toBe(`  ${node.summary}`);
    for (const line of node.use_when) expect(lines).toContain(`  use when    ${line}`);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}owner_field +column +(default \S+ +)?required/));
    expect(lines).toContain('    owner_field: the column owner_id, which DataOwnershipInEntity always adds');
  });

  it('shows the parts of a list parameter as rows of their own, and the forms a condition takes', async () => {
    const { out } = await run(['access', 'types', 'AuthzValueExists', '--format', 'text']);
    const lines = out.split('\n');
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}join\[\]\.local_column +column +required +Column on the protected table$/));
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}exists\.join\[\]\.ref_column +column +required +Column on the third table$/));
    expect(lines.slice(lines.indexOf('  a condition'), -1)).toEqual([
      '  a condition',
      '    {"field": <column>, "op": <op>, "value": <value>}, on a column of the table the conditions apply to.',
      '    op is one of =, !=, >, <, >=, <=, LIKE, NOT LIKE, IS NULL and IS NOT NULL; the last two take no value.',
      '    value is a constant, or a function call: {"schema": "jwt_public", "function": "current_user_id"} is the signed-in person.',
      '    "ref": {"field": <column>} in place of "value" compares with another column of that table.',
      '    A list of conditions must all hold; {"AND": [...]}, {"OR": [...]} and {"NOT": {...}} combine them.',
      '  needs on the table',
      '    another table, which its parameters name'
    ]);
    expect((await run(['access', 'types', 'AuthzMemberOwner', '--format', 'text'])).out).not.toContain('a condition');
  });

  it('sends a node type to table nodes, which shows it, and a mistyped rule type to the one meant', async () => {
    const node = await run(['access', 'types', 'DataPublishable']);
    const typo = await run(['access', 'types', 'AuthzPublishabl']);

    expect(node.code).toBe(2);
    expect(node.json.error.message).toBe('DataPublishable is a node type, not a rule type.');
    expect(node.json.meta.next[0]).toMatchObject({ command: 'constructive table nodes DataPublishable', why: 'See the node type DataPublishable' });
    expect(typo.code).toBe(2);
    expect(typo.json.error.message).toBe('AuthzPublishabl is not a rule type; did you mean "AuthzPublishable"?');
    expect(typo.json.meta.next[0]).toMatchObject({ command: 'constructive access types AuthzPublishable' });
  });

  it.each([['access', 'add'], ['access', 'set'], ['table', 'add']])('says in the help of %s %s that access types lists the rule types', async (...argv) => {
    const { code, out } = await run([...argv, '--help']);
    expect(code).toBe(0);
    expect(out).toContain('The rule types: constructive access types, and constructive access types <type> for one.');
  });
});

describe('access set with no rule', () => {
  it('refuses an empty rule list before it reads anything, and says how to close the table', async () => {
    const { code, json } = await run(['access', 'set', 'tasks', '--rule', '[]']);
    expect(code).toBe(2);
    expect(json.error.code).toBe('invalid-input');
    expect(json.error.message).toMatch(/give one AuthzDenyAll rule for select, insert, update and delete/);
  });

  it('says in its --rule how to close the table, with a rule that does it among the examples', async () => {
    const { json } = await run(['access', 'set', '--schema']);
    const rule = json.input.properties.rule;
    expect(rule.description).toMatch(/AuthzDenyAll/);
    expect(rule.examples).toContainEqual([{ $type: 'AuthzDenyAll', privileges: ['select', 'insert', 'update', 'delete'] }]);
  });
});

describe('the next steps of access explain', () => {
  const finding = (id: string, columns?: string[]): AccessFinding => ({ id, level: 'medium', summary: id, risk: '', fix: '', operations: ['update'], ...(columns ? { columns } : {}) });
  const table = (findings: AccessFinding[]): ExplainedTable => ({ name: 'notes', rules: [], grants: [], rowSecurity: true, findings });

  it('gives each finding the commands that carry out its fix, each command once, and every one runs', async () => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    const steps = explainNext({
      tables: [table([finding('owner-outlives-membership'), finding('anyone-can-change'), finding('granted-without-policy'), finding('required-column-not-set', ['entity_id'])])]
    }, real);
    expect(steps.map((step) => step.argv.slice(1))).toEqual([
      ['access', 'set', 'notes', '--rule', '<rule>'],
      ['access', 'types'],
      ['access', 'set', 'notes', '--rule', '<rule>', '--dry-run'],
      ['access', 'add', 'notes', '--rule', '<rule>'],
      ['field', 'update', 'notes', 'entity_id', '--no-is-required'],
      ['field', 'delete', 'notes', 'entity_id']
    ]);
    for (const step of steps) {
      const words = step.argv.slice(1).filter((word) => !word.startsWith('<') && word !== '--rule' && word !== '--dry-run');
      expect((await run([...words, '--help'])).code).toBe(0);
    }
  });

  it('gives a table that lets anyone make a change a plan of other rules that changes nothing, since a table open to all may be what it is for', async () => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    const [step, ...rest] = explainNext({ tables: [table([finding('anyone-can-change')])] }, real);

    expect([step.argv.slice(1), ...rest.map((each) => each.argv.slice(1))]).toEqual([['access', 'set', 'notes', '--rule', '<rule>', '--dry-run'], ['access', 'types']]);
    expect(step.why).toMatch(/^Only if not everyone who can use the table should make this change/);
  });

  it('gives a table whose rule lacks its grant the access set of the same rules, which adds the grant, as a plan that changes nothing', async () => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    const given = { $type: 'AuthzDirectOwner', privileges: ['select', 'insert'], permissive: true, policy_role: 'authenticated', data: { entity_field: 'owner_id' } };
    const rules = [{ ...given, words: 'words', risks: ['risk'] }] as unknown as ExplainedTable['rules'];

    const steps = explainNext({ tables: [{ ...table([finding('policy-without-grant')]), rules }] }, real);

    expect(steps.map((step) => step.argv.slice(1))).toEqual([['access', 'set', 'notes', '--rule', JSON.stringify(given), '--dry-run']]);
    expect(steps[0].why).toMatch(/grant/);
    // Signed out is the only thing that stops it: the words parse.
    expect((await run(steps[0].argv.slice(1))).code).toBe(4);
  });

  describe('new-app-members-refused', () => {
    const ALL = ['select', 'insert', 'update', 'delete'];
    const rule = (type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      ({ $type: type, privileges: ALL, permissive: true, policy_role: 'authenticated', data, words: 'words', risks: ['risk'], ...extra }) as unknown as ExplainedTable['rules'][number];
    const lockedOut = (rules: ExplainedTable['rules']) => ({ tables: [{ ...table([finding('new-app-members-refused')]), rules }] });

    it('gives first the access set that checks the owner column in place of the app membership, keeps the other rules, and it parses as a dry run', async () => {
      const { ctx: real } = await commandContext([], { env, cwd: stash });
      const human = rule('AuthzNoPrincipal', {}, { privileges: ['insert'], permissive: false });
      const steps = explainNext(lockedOut([rule('AuthzAppMemberOwner', { owner_field: 'author_id' }), human]), real);

      expect(steps[0].argv.slice(1)).toEqual([
        'access', 'set', 'notes',
        '--rule', JSON.stringify({ $type: 'AuthzDirectOwner', privileges: ALL, permissive: true, policy_role: 'authenticated', data: { entity_field: 'author_id' } }),
        '--rule', JSON.stringify({ $type: 'AuthzNoPrincipal', privileges: ['insert'], permissive: false, policy_role: 'authenticated', data: {} }),
        '--dry-run'
      ]);
      expect(steps[0].why).toMatch(/their own rows/);
      // Signed out is the only thing that stops it: the words parse.
      expect((await run(steps[0].argv.slice(1))).code).toBe(4);
    });

    it.each([
      ['an app membership with no owner column', rule('AuthzAppMembership', {})],
      ['an app owner rule that also asks for an admin', rule('AuthzAppMemberOwner', { owner_field: 'owner_id', is_admin: true })]
    ])('gives the rule to fill in for %s, since no owner rule says the same', async (_label, given) => {
      const { ctx: real } = await commandContext([], { env, cwd: stash });
      const steps = explainNext(lockedOut([given]), real);
      expect(steps.map((step) => step.argv.slice(1))).toEqual([['access', 'set', 'notes', '--rule', '<rule>'], ['access', 'types']]);
    });
  });

  it('gives a table that a node of another table made only the explain of that table, whose rules it copies, and no change of its own rules', async () => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    const history = { ...table([finding('anyone-can-change')]), name: 'notes_history', derivedFrom: { table: 'notes', kind: 'history', node: 'DataHistory' } };
    const steps = explainNext({ tables: [history] }, real);

    expect(steps.map((step) => step.argv.slice(1))).toEqual([['access', 'explain', 'notes']]);
    expect((await run(['access', 'explain', '--help'])).code).toBe(0);
  });

  it('gives no step for a table with no finding, nor for a finding no command fixes', () => {
    expect(explainNext({ tables: [table([]), table([finding('policies-without-row-security')])] }, ctx)).toEqual([]);
  });
});

describe('how the rules are tested for real', () => {
  type NextOf = (details: unknown, params: Record<string, unknown>, ctx: CommandContext) => Promise<NextStep[]>;
  const nextOf = (name: string): NextOf => accessEntries.find((candidate) => candidate.options.name === name).options.next as NextOf;
  const notes: ExplainedTable = { name: 'notes', rules: [], grants: [], rowSecurity: true, findings: [] };

  it.each(['access explain', 'access set', 'access add'])('%s ends with the steps that make a user of the app and sign in to the app as it, and both run', async (name) => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    const steps = (await nextOf(name)({ tables: [notes] }, { table_name: 'notes' }, real)).slice(-2);
    expect(steps.map((step) => step.argv.slice(1))).toEqual([
      ['app', 'members', 'add', '<email>', '--save-password', path.join(os.homedir(), 'test-user.pw')],
      ['app', 'login', '--email', '<email>', '--password-stdin']
    ]);
    for (const step of steps) expect((await run([...step.argv.slice(1).filter((word) => !/^(<|--)/.test(word)), '--help'])).code).toBe(0);
  });

  it('access explain gives no such step when the app has no table', async () => {
    const { ctx: real } = await commandContext([], { env, cwd: stash });
    expect(await nextOf('access explain')({ tables: [] }, {}, real)).toEqual([]);
  });
});
