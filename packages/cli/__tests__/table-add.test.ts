import { blueprintProblems, expandBlueprintDefaults, type ProvisionBlueprintDetails, provisionBlueprintTool } from '@agentic-kit/db-tools';
import { OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { accessEntries, OWNER_NODE, OWNER_ONLY_RULE } from '../src/commands/access';
import { nodeTypesText, tableAddNext, tableAddText, tableBlueprint, toolEntries } from '../src/commands/tools';
import { jsonArgv } from '../test-utils/argv';
import { commandContext } from '../test-utils/command-context';

const RULE = JSON.stringify(OWNER_ONLY_RULE);

describe('tableBlueprint', () => {
  it.each([
    [[], []],
    [['title:text:required', 'done:boolean'], [{ name: 'title', type: 'text', is_required: true }, { name: 'done', type: 'boolean' }]],
    [['tags:text[]', 'due_at:timestamptz'], [{ name: 'tags', type: 'text[]' }, { name: 'due_at', type: 'timestamptz' }]],
    // A default is the constant it names, or the text field add takes; it may hold a colon.
    [
      ['done:boolean:default=false', 'rank:integer:required:default=3', 'due_at:timestamptz:default=now()', "label:text:default='a:b'"],
      [
        { name: 'done', type: 'boolean', default: false },
        { name: 'rank', type: 'integer', is_required: true, default: 3 },
        { name: 'due_at', type: 'timestamptz', default: 'now()' },
        { name: 'label', type: 'text', default: "'a:b'" }
      ]
    ]
  ])('maps --field %j, --node and --rule to one table with those fields, nodes and rules', (specs, fields) => {
    expect(tableBlueprint({ name: 'tasks', field: specs, node: [OWNER_NODE], rule: [OWNER_ONLY_RULE] })).toEqual({
      name: 'tasks',
      description: 'Add the table "tasks"',
      definition: { tables: [{ table_name: 'tasks', nodes: [OWNER_NODE], policies: [OWNER_ONLY_RULE], fields }] }
    });
  });

  it('takes a node as JSON with its data', () => {
    const node = { $type: 'DataDirectOwner', data: { owner_field_name: 'author_id' } };
    const rule = { ...OWNER_ONLY_RULE, data: { entity_field: 'author_id' } };
    expect(tableBlueprint({ name: 'notes', node: [node], rule: [rule] }).definition.tables[0]).toMatchObject({ nodes: [node], policies: [rule] });
  });

  it('sends a default the registry blueprint schema takes, so a row that leaves the field out gets it, not null', () => {
    const blueprint = tableBlueprint({ name: 'tasks', field: ['title:text:required', 'done:boolean:default=false'], node: [OWNER_NODE], rule: [OWNER_ONLY_RULE] });
    expect(blueprintProblems(expandBlueprintDefaults(blueprint.definition as unknown as Record<string, unknown>))).toEqual([]);
    expect(provisionBlueprintTool.parameters.parse(blueprint).definition.tables[0].fields).toEqual([{ name: 'title', type: 'text', is_required: true }, { name: 'done', type: 'boolean', default: false }]);
  });

  it('gives an owner-only example that the registry blueprint schema takes as it is, and the tool input check keeps', () => {
    const blueprint = tableBlueprint({ name: 'tasks', field: ['title:text'], node: [OWNER_NODE], rule: [OWNER_ONLY_RULE] });
    expect(blueprintProblems(expandBlueprintDefaults(blueprint.definition as unknown as Record<string, unknown>))).toEqual([]);
    expect(provisionBlueprintTool.parameters.parse(blueprint).definition.tables).toEqual(blueprint.definition.tables);
  });
});

describe('the result of table add', () => {
  const details = {
    created: 1,
    total: 1,
    junctionTables: [] as Array<{ name: string; links: [string, string] }>,
    attached: [] as ProvisionBlueprintDetails['attached'],
    realtime: [] as ProvisionBlueprintDetails['realtime'],
    error: null as string | null,
    constructionId: 'c-1',
    findings: [] as Array<{ table: string; id: string; level: 'high' | 'medium' | 'low'; summary: string; columns?: string[] }>,
    tables: [
      {
        name: 'abc',
        requestedName: 'a_b_c',
        fields: [{ name: 'xy', requestedName: 'x_y', type: 'text', isRequired: false, defaultValue: null as string | null }],
        policies: ['AuthzAppMemberOwner'],
        relationCount: 0
      }
    ]
  };

  it('says in one sentence each that the backend stored another name, and names the stored table in its next steps, the last of which adds rows', async () => {
    const text = tableAddText(details);
    expect(text).toContain('The backend stored the table "a_b_c" as "abc", and the field "x_y" as "xy". Use the stored names in other commands.');
    const stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
    try {
      const env: NodeJS.ProcessEnv = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
      for (const name of OVERRIDE_ENV_VARS) delete env[name];
      const { ctx } = await commandContext([], { env, cwd: stash });
      expect((await tableAddNext(details, ctx)).map((step) => step.argv.slice(1))).toEqual([['schema', 'show'], ['access', 'explain', 'abc'], ['records', 'add', 'abc', '--records', '<json>']]);
    } finally {
      fs.rmSync(stash, { recursive: true, force: true });
    }
  });

  it.each(['table add', 'access add'])('%s warns of each finding the change brings, which a run approved with --yes never showed', (name) => {
    const entry = [...toolEntries, ...accessEntries].find((candidate) => candidate.options.name === name);
    const finding = { table: 'abc', id: 'new-app-members-refused', level: 'medium' as const, summary: 'A new member is refused.', columns: ['owner_id'] };
    expect(entry.options.warnings({ ...details, success: true, message: '', findings: [finding] } as never)).toEqual(['abc: finding (medium): A new member is refused. Column: owner_id.']);
    expect(entry.options.warnings({ ...details, success: true, message: '' } as never)).toEqual([]);
  });

  it('names what a realtime node of the table made', () => {
    const realtime = [{ table: 'a_b_c', subscriberTable: 'a_b_c_subscriber', operations: ['INSERT', 'UPDATE', 'DELETE'] }];
    expect(tableAddText({ ...details, realtime })).toContain(
      'Realtime for a_b_c: the realtime module, unless the database has it, the subscriber table a_b_c_subscriber, 3 triggers (INSERT, UPDATE, DELETE).'
    );
  });

  it('adds no sentence when every name was stored as given', () => {
    const plain = { ...details, tables: [{ ...details.tables[0], requestedName: undefined as string | undefined, fields: [] as typeof details.tables[0]['fields'] }] };
    expect(tableAddText(plain)).not.toContain('stored');
  });
});

describe('table add on the command line', () => {
  let stash: string;
  let project: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(() => {
    stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
    env = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
    for (const name of OVERRIDE_ENV_VARS) delete env[name];
  });

  afterEach(() => {
    fs.rmSync(stash, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  });

  async function run(argv: string[]) {
    let out = '';
    const stdout = new Writable({ write(chunk, _encoding, done) { out += chunk; done(); } });
    const code = await createConstructiveCli().run(jsonArgv(argv), { stdin: new PassThrough(), stdout, stderr: new PassThrough(), env, cwd: project });
    return { code, json: JSON.parse(out) };
  }

  it('lists the node types a table takes, and shows one with the columns it adds and its parameters, in the form of access types', async () => {
    const list = await run(['table', 'nodes']);
    const one = await run(['table', 'nodes', 'DataDirectOwner']);

    expect(list.code).toBe(0);
    expect(list.json.data.types.map((type: { name: string }) => type.name)).toEqual(expect.arrayContaining(['DataOwnedFields']));
    expect(list.json.data.types.map((type: { name: string }) => type.name)).not.toContain('CheckGreaterThan');
    const lines = nodeTypesText(one.json.data).split('\n');
    expect(lines.slice(0, 3)).toEqual(['DataDirectOwner', expect.stringMatching(/^ {2}\S/), '  adds columns: owner_id uuid']);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}owner_field_name +column +default owner_id +Column name for owner ID$/));
  });

  it('shows a check with its parameters and where it goes', async () => {
    const check = await run(['table', 'nodes', 'CheckGreaterThan']);

    expect(check.code).toBe(0);
    const lines = nodeTypesText(check.json.data).split('\n');
    expect(lines.slice(0, 4)).toEqual([
      'CheckGreaterThan',
      expect.stringMatching(/^ {2}Adds a CHECK constraint/),
      '  Not a node: give it in the check_constraints of a table in a blueprint, as {"$type": "CheckGreaterThan", "name": "<constraint name>", "data": {<its parameters>}}.',
      '  adds columns: none'
    ]);
    expect(lines).toContainEqual(expect.stringMatching(/^ {4}column +column +Single column to compare against value/));
  });

  it('gives every key of a blueprint in blueprint apply --schema, a field\'s min, max, regexp and index among them, with an example the blueprint checks take', async () => {
    const definition = (await run(['blueprint', 'apply', '--schema'])).json.input.properties.definition;

    expect(Object.keys(definition.properties)).toEqual(expect.arrayContaining(['tables', 'relations', 'indexes', 'unique_constraints', 'check_constraints', 'full_text_searches']));
    const table = definition.properties.tables.items;
    expect(Object.keys(table.properties)).toEqual(expect.arrayContaining(['table_name', 'fields', 'nodes', 'policies', 'check_constraints']));
    expect(Object.keys(table.properties.fields.items.properties)).toEqual(expect.arrayContaining(['name', 'type', 'is_required', 'default', 'min', 'max', 'regexp', 'index']));
    expect(JSON.stringify(table.properties.nodes)).toContain('constructive table nodes <type>');
    expect(JSON.stringify(table.properties.policies)).toContain('constructive access types <type>');
    expect(JSON.stringify(definition)).not.toContain('$ref');
    const [example] = definition.examples;
    expect(example.tables.flatMap((each: { fields: object[] }) => each.fields)).toContainEqual(expect.objectContaining({ min: expect.any(Number), max: expect.any(Number) }));
    expect(blueprintProblems(expandBlueprintDefaults(example))).toEqual([]);
  });

  it('takes the table of schema show as its argument', async () => {
    expect((await run(['schema', 'show', 'tasks'])).code).not.toBe(2);
  });

  it('refuses a table with no rule before it plans, and its first step adds the owner-only rule to the same input', async () => {
    const { code, json } = await run(['table', 'add', '--name=-tasks', '--field', 'title:text']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'missing-input', details: { missing: ['--rule'] } });
    expect(json.error.hint).toMatch(/^Without a rule, no one can read or change the rows\. /);
    expect(json.meta.next[0].argv.slice(1)).toEqual(['table', 'add', '--name', '-tasks', '--field', 'title:text', '--rule', RULE, '--json']);
    expect((await run(json.meta.next[0].argv.slice(1))).code).not.toBe(2);
    expect((await run(['table', 'add', '--schema'])).json.input.properties.rule.examples).toEqual([[OWNER_ONLY_RULE]]);
  });

  it('states the rule of the table name in its schema, and refuses an empty one before the command runs', async () => {
    expect((await run(['table', 'add', '--schema'])).json.input.properties.name).toMatchObject({ minLength: 1, maxLength: 63 });
    const { code, json } = await run(['table', 'add', '', '--rule', RULE]);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '<name>' } });
  });

  it.each([
    ['title', 'must be name:type, name:type:required or name:type:default=<value>'],
    ['title:text:required:unique', 'must be name:type, name:type:required or name:type:default=<value>'],
    ['done:boolean:default=', 'its default is empty'],
    [':text', 'its name must start with a letter or _'],
    ['my-title:text', 'its name must start with a letter or _'],
    ['title:', 'its type must be a type name'],
    ['title:te-xt', 'its type must be a type name'],
    ['title:text:optional', 'its third part can only be required or default=<value>']
  ])('refuses --field %j before the command runs, and names the part that is wrong', async (field, words) => {
    const { code, json } = await run(['table', 'add', 'tasks', '--rule', RULE, '--field', field]);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--field', issues: [expect.objectContaining({ path: '[0]' })] } });
    expect(json.error.message.startsWith(`--field is not valid: at [0], ${words}`)).toBe(true);
  });

  it.each([
    [['--field', 'title:text', '--field', 'title:boolean'], 1, 'an earlier --field has the same name'],
    [['--field', 'id:uuid'], 0, 'the table already gets a column of that name'],
    [['--field', 'owner_id:uuid'], 0, 'the table already gets a column of that name'],
    [['--field', 'created_at:timestamptz'], 0, 'the table already gets a column of that name']
  ])('refuses %j, a field the table already gets, before anything is sent, by its index and without its text', async (flags, index, words) => {
    const { code, json } = await run(['table', 'add', 'tasks', '--rule', RULE, '--node', OWNER_NODE, ...flags]);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--field', path: `[${index}]` } });
    expect(json.error.message.startsWith(`--field is not valid: at [${index}], ${words}`)).toBe(true);
    expect(JSON.stringify(json.error)).not.toContain(flags[flags.length - 1]);
  });

  it('names the --node that has no "$type" by its index', async () => {
    const { code, json } = await run(['table', 'add', 'tasks', '--rule', RULE, '--node', OWNER_NODE, '--node', '{"data":{}}']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--node' } });
    expect(json.error.message).toBe('--node is not valid: at [1], the required key "$type" is missing.');
  });

  it.each([
    ['--node', 'data-direct-owner'],
    ['--rule', 'AuthzDirectOwner']
  ])('refuses %s %j by its form before the command runs', async (flag, value) => {
    const { code, json } = await run(['table', 'add', 'tasks', '--rule', RULE, flag, value]);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag } });
  });

  it.each([
    ['--rule', ['--rule', '{"$type": S3cretW4}'], undefined],
    ['--rule', ['--rule', RULE, '--rule', '{"$type":"S3cretW4"'], 19],
    ['--node', ['--rule', RULE, '--node', '{"$type": S3cretW4}'], undefined],
    ['--node', ['--rule', RULE, '--node', '{"$type":"S3cretW4"'], 19]
  ])('names the %s that is not JSON, and where, and never repeats its text', async (flag, flags, position) => {
    const { code, json } = await run(['table', 'add', 'tasks', ...flags]);
    expect(code).toBe(2);
    expect(JSON.stringify(json)).not.toContain('S3cretW4');
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag } });
    expect(json.error.message).toMatch(/is not valid: at \[\d\], it is not JSON/);
    if (position !== undefined) expect(json.error.message).toContain(`at character ${position}`);
  });

  it('takes no --access: the flag is gone', async () => {
    const { code, json } = await run(['table', 'add', 'tasks', '--access', 'team']);
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'unknown-flag', details: { flag: '--access' } });
  });
});
