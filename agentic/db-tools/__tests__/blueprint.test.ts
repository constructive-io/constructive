import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { constructiveDbTools } from '../src';
import { expandBlueprintDefaults } from '../src/blueprint/blueprint-defaults';
import { blueprintProblems } from '../src/blueprint/blueprint-schema';
import { fieldTypeToTypeName, toFieldDefault, toFieldType } from '../src/blueprint/field-type';
import { configureHost } from '../src/host';
import { DATABASE_ID, type FakeBackend, type GraphQLAnswer, projectAnswer, type SeenRequest, startFakeBackend, testEndpointHost, writeBinding } from './fake-backend';

describe('field-type conversions', () => {
  it('round-trips array types', () => {
    expect(toFieldType('text[]')).toEqual({ name: 'text', array_dimensions: 1 });
    expect(fieldTypeToTypeName({ name: 'text', array_dimensions: 1 })).toBe('text[]');
  });

  it('parses defaults into structured FieldDefault values', () => {
    expect(toFieldDefault('now()')).toEqual({ function: 'now' });
    expect(toFieldDefault('CURRENT_TIMESTAMP')).toEqual({ sql_keyword: 'CURRENT_TIMESTAMP' });
    expect(toFieldDefault("'draft'")).toEqual({ value: 'draft' });
    expect(toFieldDefault('42')).toEqual({ value: 42 });
    expect(toFieldDefault(null)).toBeUndefined();
  });
});

type Expanded = { tables: Array<Record<string, unknown>> } & Record<string, unknown>;
const expand = (definition: Record<string, unknown>) => expandBlueprintDefaults(definition) as Expanded;
const nodeTypes = (nodes: unknown) => (nodes as Array<string | { $type: string }>).map((node) => (typeof node === 'string' ? node : node.$type));

describe('blueprintProblems', () => {
  it('passes a node that leaves out a parameter the backend does not need', () => {
    const definition = {
      tables: [
        {
          table_name: 'notes',
          fields: [{ name: 'body', type: { name: 'text' } }],
          nodes: [
            { $type: 'SearchBm25', data: { field_name: 'body' } },
            { $type: 'DataMemberOwner', data: { entity_type: 'org' } }
          ]
        }
      ]
    };
    expect(blueprintProblems(definition)).toEqual([]);
  });

  it('names a top-level key the blueprint build does not read, and the key meant when it is a typo', () => {
    expect(blueprintProblems({ tables: [], views: [{ name: 'titles' }] })).toEqual([
      'definition has the key "views", which the blueprint build does not read, so it would make nothing for it: take it out.',
    ]);
    expect(blueprintProblems({ tables: [], relation: [] })).toEqual([expect.stringContaining('definition has the key "relation"; did you mean "relations"?')]);
  });
});

describe('expandBlueprintDefaults', () => {
  it('derives nodes, default grants and rule defaults for a bare table, and gives each field the backend form', () => {
    const [table] = expand({
      tables: [
        {
          table_name: 'posts',
          fields: [
            { name: 'id', type: 'uuid' },
            { name: 'title', type: 'text', is_required: true, default: "'untitled'" },
          ],
          policies: [{ $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } }],
        },
      ],
    }).tables;
    expect(table.use_rls).toBe(true);
    expect(Array.isArray(table.grants)).toBe(true);
    expect(nodeTypes(table.nodes)[0]).toBe('DataId');
    expect(nodeTypes(table.nodes).at(-1)).toBe('DataTimestamps');
    expect(table.fields).toEqual([
      { name: 'id', type: { name: 'uuid' } },
      { name: 'title', type: { name: 'text' }, is_required: true, default: { value: 'untitled' } },
    ]);
    expect(table.policies).toEqual([
      { $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' }, privileges: ['select', 'insert', 'update', 'delete'], policy_role: 'authenticated', permissive: true },
    ]);
  });

  it('keeps the grants a table gives, and gives the default only to a table that has none', () => {
    const readOnly = [{ roles: ['authenticated'], privileges: [['select', '*']] }];
    const [posts, notes] = expand({
      tables: [
        { table_name: 'posts', policies: [{ $type: 'AuthzAllowAll' }], grants: readOnly },
        { table_name: 'notes', policies: [{ $type: 'AuthzAllowAll' }] },
      ],
    }).tables;
    expect(posts.grants).toEqual(readOnly);
    expect(notes.grants).toEqual([{ roles: ['authenticated'], privileges: [['select', '*'], ['insert', '*'], ['update', '*'], ['delete', '*']] }]);
  });

  it('gives the junction table a many-to-many relation makes the grants a new table gets, and keeps the grants a relation gives', () => {
    const link = { $type: 'RelationManyToMany', source_table: 'posts', target_table: 'tags', junction_table_name: 'post_tags', delete_action: 'c' };
    const readOnly = [{ roles: ['authenticated'], privileges: [['select', '*']] }];
    const [made, given, existing] = expand({
      tables: [],
      relations: [
        { ...link, policies: [{ $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'anonymous' }] },
        { ...link, grants: readOnly },
        { ...link, junction_table_id: 'j1' },
      ],
    }).relations as Array<Record<string, unknown>>;

    expect(made.grants).toEqual([
      { roles: ['authenticated'], privileges: [['select', '*'], ['insert', '*'], ['update', '*'], ['delete', '*']] },
      { roles: ['anonymous'], privileges: [['select', '*']] },
    ]);
    expect(given.grants).toEqual(readOnly);
    expect(existing).not.toHaveProperty('grants');
  });

  it('keeps every key of the definition it does not fill in, at the top and in a table', () => {
    const indexes = [{ table_name: 'posts', columns: ['title'], access_method: 'btree' }];
    const expanded = expand({
      tables: [{ table_name: 'posts', schema_name: 'app_public', policies: [{ $type: 'AuthzAllowAll' }], unique_constraints: [{ columns: ['title'] }] }],
      relations: [{ $type: 'RelationBelongsTo', source_table: 'posts', target_table: 'users', source_schema: 'app_public', target_schema: 'app_public', delete_action: 'c' }],
      indexes,
      check_constraints: [],
    });
    expect(expanded.indexes).toEqual(indexes);
    expect(expanded.check_constraints).toEqual([]);
    expect(expanded.relations).toEqual([
      { $type: 'RelationBelongsTo', source_table: 'posts', target_table: 'users', source_schema: 'app_public', target_schema: 'app_public', delete_action: 'c' },
    ]);
    expect(expanded.tables[0]).toMatchObject({ schema_name: 'app_public', unique_constraints: [{ columns: ['title'] }] });
  });
});

// The registry decides which Data node a rule needs and which columns that node adds.
describe('expandBlueprintDefaults follows the registry', () => {
  const tableOf = (policies: Array<{ $type: string; data?: Record<string, unknown> }>, fields?: { name: string; type: string }[]) =>
    expand({ tables: [{ table_name: 'items', policies, ...(fields ? { fields } : {}) }] }).tables[0] as { nodes: unknown; fields?: { name: string }[] };

  it('passes the publish column names of AuthzPublishable to DataPublishable', () => {
    expect(tableOf([{ $type: 'AuthzPublishable', data: { is_published_field: 'live' } }]).nodes).toContainEqual({
      $type: 'DataPublishable',
      data: { is_published_field_name: 'live', published_at_field_name: 'published_at' },
    });
  });

  it('adds the Data nodes the policies inside an AuthzComposite need', () => {
    const composite = { OR: [{ AuthzDirectOwner: { entity_field: 'owner_id' } }, { AuthzAppMembership: {} }] };
    expect(nodeTypes(tableOf([{ $type: 'AuthzComposite', data: composite }]).nodes)).toContain('DataDirectOwner');
  });

  it('adds the Data node of AuthzMemberOwner', () => {
    expect(nodeTypes(tableOf([{ $type: 'AuthzMemberOwner', data: { membership_type: 2 } }]).nodes)).toContain('DataOwnershipInEntity');
  });

  it('keeps a field that a Data node also adds (DataTags): the backend creates the field, and the node keeps it', () => {
    const [table] = expand({
      tables: [{ table_name: 'items', nodes: [{ $type: 'DataTags', data: { field_name: 'labels' } }], policies: [{ $type: 'AuthzAllowAll' }], fields: [{ name: 'labels', type: 'text' }, { name: 'title', type: 'text' }] }],
    }).tables;
    expect((table.fields as { name: string }[]).map((field) => field.name)).toEqual(['labels', 'title']);
  });
});

describe('provision_blueprint sends the blueprint the schema takes', () => {
  let cwd: string;
  let backend: FakeBackend;

  // The project database has the schemas app_public and sales, the table users, and refuses to create a blueprint.
  function answer({ query }: SeenRequest): GraphQLAnswer {
    if (/ProbeDatabase/.test(query)) return projectAnswer(query, 'ME');
    if (/\bschemas\b/.test(query)) return { data: { schemas: { nodes: [{ id: 'schema-1', name: 'app_public' }, { id: 'schema-2', name: 'sales' }] } } };
    if (/createBlueprint/.test(query)) return { data: null, errors: [{ message: 'the test backend refuses every change' }] };
    if (/\btables\b/.test(query)) return { data: { tables: { nodes: [{ id: 't1', name: 'users' }] } } };
    return { data: {} };
  }

  beforeEach(async () => {
    cwd = mkdtempSync(path.join(os.tmpdir(), 'db-blueprint-'));
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb', ownerId: 'b0000000-0000-4000-8000-00000000000e' } });
    backend = await startFakeBackend(answer);
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
      backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    });
  });
  afterEach(async () => {
    rmSync(cwd, { recursive: true, force: true });
    await backend.close();
  });

  const tool = constructiveDbTools.find((candidate) => candidate.name === 'provision_blueprint');
  const sent = () => backend.requests.find(({ query }) => /createBlueprint/.test(query))?.variables as { input: { blueprint: { definition: Record<string, unknown> } } } | undefined;

  it('takes a relation that names the schema of each end, and sends the keys as given', async () => {
    const relation = { $type: 'RelationBelongsTo', source_table: 'deals', target_table: 'contacts', source_schema: 'sales', target_schema: 'app_public', field_name: 'contact_id', delete_action: 'c' };
    const params = {
      name: 'crm',
      description: 'CRM',
      definition: {
        tables: [
          { table_name: 'contacts', policies: [{ $type: 'AuthzAllowAll' }] },
          { table_name: 'deals', schema_name: 'sales', policies: [{ $type: 'AuthzAllowAll' }] },
        ],
        relations: [relation],
      },
    };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure?.message).toBe('Failed to provision "crm": the backend answered with an error without a public code.');
    expect(sent()?.input.blueprint.definition.relations).toEqual([relation]);
  });

  it.each([
    ['the row id', [{ name: 'id', type: 'uuid' }], 'the field id is the row id'],
    ['a column a rule\'s node adds, with another type', [{ name: 'owner_id', type: 'text' }], 'the field owner_id is text, and DataDirectOwner adds owner_id as uuid'],
  ])('refuses a field that is %s, and sends nothing', async (_case, fields, message) => {
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', fields, policies: [{ $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } }] }] } };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining(message) });
    expect(sent()).toBeUndefined();
  });

  it.each([
    ['a type the backend builds no table with', 'DataBulk', 'The backend builds no table with DataBulk'],
    ['a rule type', 'AuthzAllowAll', 'AuthzAllowAll is a rule type, not a node'],
    ['a name that is no node type', 'DataFoo', 'DataFoo is not a node type'],
  ])('refuses a node that is %s, with the call that lists the node types a table takes, and sends nothing', async (_case, node, message) => {
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', nodes: [node], policies: [{ $type: 'AuthzAllowAll' }] }] } };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining(`Table "notes": ${message}`),
      calls: [expect.objectContaining({ tool: 'describe_node_type', input: {} })],
    });
    expect(sent()).toBeUndefined();
  });

  it('refuses a blueprint the registry schema does not take, with a hint that names no package', async () => {
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', fields: [{ name: 'rating', type: 'integer', min: 'one' }], policies: [{ $type: 'AuthzAllowAll' }] }] } };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toEqual({ code: 'invalid-input', message: expect.stringMatching(/^The blueprint is not valid: .*min/), hint: 'Fix each place the message names.' });
    expect(sent()).toBeUndefined();
  });

  it('refuses a check given as a node, says where it goes, and gives the call that shows its parameters', async () => {
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', nodes: ['CheckGreaterThan'], policies: [{ $type: 'AuthzAllowAll' }] }] } };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message:
        'Table "notes": CheckGreaterThan is a check constraint, not a node: give it in the check_constraints of the table in a blueprint, ' +
        'as {"$type": "CheckGreaterThan", "name": "<constraint name>", "data": {<its parameters>}}.',
      calls: [expect.objectContaining({ tool: 'describe_node_type', input: { type: 'CheckGreaterThan' } }), expect.objectContaining({ tool: 'describe_node_type', input: {} })],
    });
    expect(sent()).toBeUndefined();
  });

  it('takes an org hierarchy rule whose person column a node of the table adds', async () => {
    const chart = { $type: 'AuthzOrgHierarchy', privileges: ['select'], data: { direction: 'down', entity_field: 'org_id', anchor_field: 'owner_id' } };
    const params = { name: 'reports', description: 'Reports', definition: { tables: [{ table_name: 'reports', fields: [{ name: 'org_id', type: 'uuid' }], nodes: ['DataDirectOwner'], policies: [chart] }] } };

    await tool.execute(tool.parameters.parse(params), { cwd });

    expect((sent()?.input.blueprint.definition.tables as Array<{ policies: unknown[] }>)[0].policies).toEqual([expect.objectContaining({ $type: 'AuthzOrgHierarchy' })]);
  });

  it('refuses a table that names a field by a name the backend stores differently, and sends nothing', async () => {
    const pair = [{ name: 'a_id', type: 'uuid' }, { name: 'b_id', type: 'uuid' }];
    const differ = { $type: 'CheckNotEqual', name: 'pair_differ', data: { columns: ['a_id', 'b_id'] } };
    const params = {
      name: 'pairs',
      description: 'Pairs',
      definition: {
        tables: [{ table_name: 'pairs', fields: pair, policies: [{ $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } }], check_constraints: [differ] }],
        indexes: [{ table_name: 'pairs', column: 'a_id', access_method: 'btree' }],
      },
    };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message:
        'Table "pairs": the backend stores the field "a_id" as "aid", but check_constraints.0.data.columns.0 and definition.indexes.0.column name it "a_id", so the build would not find it. ' +
        'The backend stores the field "b_id" as "bid", but check_constraints.0.data.columns.1 names it "b_id", so the build would not find it.',
      hint: 'Give each such field the name the backend stores, there and everywhere the blueprint names it, or a name the backend stores as it is.',
    });
    expect(sent()).toBeUndefined();
  });

  const reviews = (table: Record<string, unknown>, top: Record<string, unknown> = {}) => ({
    name: 'reviews',
    description: 'Reviews',
    definition: { tables: [{ table_name: 'reviews', fields: [{ name: 'rating', type: 'integer' }], policies: [{ $type: 'AuthzAllowAll' }], ...table }], ...top },
  });
  const above = { $type: 'CheckGreaterThan', name: 'rating_low', data: { column: 'rating', value: 0 } };
  const below = { $type: 'CheckLessThan', name: 'rating_high', data: { column: 'rating', value: 6 } };

  it.each([
    ['two checks of the table on one column', reviews({ check_constraints: [above, below] }), 'CheckGreaterThan and CheckLessThan on rating'],
    ['a check of the table and a top-level one on one column', reviews({ check_constraints: [above] }, { check_constraints: [{ ...below, table_name: 'reviews' }] }), 'CheckLessThan and CheckGreaterThan on rating'],
    ['the field\'s own check of its min and a check on the field', reviews({ fields: [{ name: 'rating', type: 'integer', min: 1 }], check_constraints: [below] }), 'the field rating\'s own check (of its min, max or regexp) and CheckLessThan on rating'],
  ])('refuses %s, which get one constraint name, with the field\'s min and max as the way, and sends nothing', async (_case, params, clash) => {
    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: `Table "reviews": ${clash} get the same constraint name, because the backend names a check after its table and its columns, so the build would fail.`,
      hint: 'For a range on one column, give the field "min" and "max", which are both included, in place of the checks: {"name": "rating", "type": "integer", "min": <lowest>, "max": <highest>}. A table takes one check for each list of columns.',
    });
    expect(sent()).toBeUndefined();
  });

  it('refuses two checks on the same columns in the same order, and takes them in another order', async () => {
    const pairs = (second: string[]) => ({
      name: 'pairs',
      description: 'Pairs',
      definition: {
        tables: [{
          table_name: 'pairs',
          fields: [{ name: 'low', type: 'numeric' }, { name: 'high', type: 'numeric' }],
          policies: [{ $type: 'AuthzAllowAll' }],
          check_constraints: [{ $type: 'CheckGreaterThan', name: 'ordered', data: { columns: ['high', 'low'] } }, { $type: 'CheckNotEqual', name: 'differ', data: { columns: second } }],
        }],
      },
    });

    const same = await tool.execute(tool.parameters.parse(pairs(['high', 'low'])), { cwd });
    expect(same.failure).toMatchObject({ message: expect.stringContaining('CheckGreaterThan and CheckNotEqual on high, low get the same constraint name'), hint: 'A table takes one check for each list of columns.' });
    expect(sent()).toBeUndefined();

    await tool.execute(tool.parameters.parse(pairs(['low', 'high'])), { cwd });
    expect(sent()).toBeDefined();
  });

  it('refuses CheckOneOf on a column that does not hold text, with min and max for a number, and takes it on text', async () => {
    const oneOf = (column: string) => ({ $type: 'CheckOneOf', name: 'allowed', data: { column, values: ['1', '2'] } });
    const fields = [{ name: 'rating', type: 'integer' }, { name: 'shipped', type: 'date' }, { name: 'tier', type: 'citext' }];

    const number = await tool.execute(tool.parameters.parse(reviews({ fields, check_constraints: [oneOf('rating')] })), { cwd });
    const date = await tool.execute(tool.parameters.parse(reviews({ fields, check_constraints: [oneOf('shipped')] })), { cwd });

    expect(number.failure).toMatchObject({
      code: 'invalid-input',
      message: 'Table "reviews": CheckOneOf compares rating with its values as text, and rating is integer, so the build would fail.',
      hint: 'For a range of numbers, give the field "min" and "max", which are both included: {"name": "rating", "type": "integer", "min": <lowest>, "max": <highest>}. CheckOneOf fits a column of text.',
    });
    expect(date.failure).toMatchObject({ message: expect.stringContaining('and shipped is date'), hint: 'CheckOneOf fits a column of text.' });
    expect(sent()).toBeUndefined();

    await tool.execute(tool.parameters.parse(reviews({ fields, check_constraints: [oneOf('tier')] })), { cwd });
    expect(sent()).toBeDefined();
  });

  it('refuses a select rule of a new table that reads the table itself, which PostgreSQL refuses as recursion, and sends nothing', async () => {
    const sameOwner = { $type: 'AuthzValueExists', privileges: ['select'], data: { ref_table: 'notes', join: [{ local_column: 'owner_id', ref_column: 'owner_id' }] } };
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', nodes: ['DataDirectOwner'], policies: [sameOwner] }] } };

    const result = await tool.execute(tool.parameters.parse(params), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message:
        'A rule of notes reads notes itself, so for "authenticated" the database refuses select on notes with "infinite recursion detected in policy": ' +
        'it checks the rules of each table a rule reads, and that leads back to a table whose rules it is checking.',
      hint: 'Let the rule read only the row\'s own columns, or another table whose rules do not lead back to this one.',
    });
    expect(sent()).toBeUndefined();
  });

  it('refuses rules of new tables that read each other when the select rule read back compares columns with the signed-in person, as an owner rule does', async () => {
    const signedIn = { schema: 'jwt_public', function: 'current_user_id' };
    const tasks = {
      table_name: 'tasks',
      nodes: ['DataDirectOwner'],
      fields: [{ name: 'title', type: 'text' }, { name: 'assignee_id', type: 'uuid' }],
      policies: [
        { $type: 'AuthzDirectOwnerAny', privileges: ['select'], data: { entity_fields: ['owner_id', 'assignee_id'] } },
        { $type: 'AuthzValueExists', privileges: ['select'], data: { ref_table: 'task_reviewers', join: [{ local_column: 'id', ref_column: 'task_id' }], conditions: [{ field: 'reviewer_id', op: '=', value: signedIn }] } },
        { $type: 'AuthzDirectOwner', privileges: ['insert', 'update', 'delete'], data: { entity_field: 'owner_id' } },
      ],
    };
    const reviewers = {
      table_name: 'task_reviewers',
      nodes: ['DataDirectOwner'],
      fields: [{ name: 'task_id', type: 'uuid' }, { name: 'reviewer_id', type: 'uuid' }],
      policies: [
        { $type: 'AuthzDirectOwnerAny', privileges: ['select'], data: { entity_fields: ['owner_id', 'reviewer_id'] } },
        {
          $type: 'AuthzComposite',
          privileges: ['insert', 'update'],
          data: { AND: [{ AuthzDirectOwner: { entity_field: 'owner_id' } }, { AuthzValueExists: { ref_table: 'tasks', join: [{ local_column: 'task_id', ref_column: 'id' }], conditions: [{ field: 'owner_id', op: '=', value: signedIn }] } }] },
        },
        { $type: 'AuthzDirectOwner', privileges: ['delete'], data: { entity_field: 'owner_id' } },
      ],
    };

    const result = await tool.execute(tool.parameters.parse({ name: 'team_board', description: 'Tasks', definition: { tables: [tasks, reviewers] } }), { cwd });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('The rules of task_reviewers read tasks, and the rules of tasks read task_reviewers, so for "authenticated" the database refuses insert and update on task_reviewers'),
    });
    expect(sent()).toBeUndefined();
  });

  it.each([
    [
      'ref_schema',
      'ref_table',
      'reviewers',
      { $type: 'AuthzComposite', privileges: ['select'], data: { AND: [{ AuthzDirectOwner: { entity_field: 'owner_id' } }, { AuthzValueExists: { ref_schema: 'app_public', ref_table: 'reviewers', join: [{ local_column: 'id', ref_column: 'task_id' }] } }] } },
    ],
    [
      'owned_schema',
      'owned_table',
      'task_shares',
      { $type: 'AuthzRelatedMemberList', privileges: ['select'], data: { owned_schema: 'public', owned_table: 'task_shares', owned_table_key: 'member_ids', owned_table_ref_key: 'task_key', this_object_key: 'share_key' } },
    ],
  ])('refuses a rule that names a table of the blueprint with "%s", and says to name it by "%s" alone', async (schemaKey, tableKey, sibling, rule) => {
    const tasks = { table_name: 'tasks', nodes: ['DataDirectOwner'], fields: [{ name: 'share_key', type: 'uuid' }], policies: [{ $type: 'AuthzDirectOwner', privileges: ['insert', 'update', 'delete'], data: { entity_field: 'owner_id' } }, rule] };
    const other = { table_name: sibling, nodes: ['DataDirectOwner'], fields: [{ name: 'task_id', type: 'uuid' }, { name: 'task_key', type: 'uuid' }, { name: 'member_ids', type: 'uuid[]' }], policies: [{ $type: 'AuthzDirectOwner', privileges: ['select', 'insert', 'update', 'delete'], data: { entity_field: 'owner_id' } }] };

    const result = await tool.execute(tool.parameters.parse({ name: 'board', description: 'Tasks', definition: { tables: [tasks, other] } }), { cwd });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining(`Table "tasks", rule 2 (${rule.$type}): "${schemaKey}" and "${tableKey}" name ${sibling}, a table of this blueprint.`) });
    expect(result.failure.calls[0]).toMatchObject({ tool: 'describe_policy_type', input: { type: rule.$type }, why: `Name ${sibling}, a table of this blueprint, by "${tableKey}" alone, with no "${schemaKey}"` });
    expect(sent()).toBeUndefined();
  });

  it('keeps a field that a rule\'s node adds with the same type, as the backend does', async () => {
    const params = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', fields: [{ name: 'owner_id', type: 'uuid' }], policies: [{ $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } }] }] } };

    await tool.execute(tool.parameters.parse(params), { cwd });

    expect((sent()?.input.blueprint.definition.tables as Array<{ fields: unknown[] }>)[0].fields).toEqual([{ name: 'owner_id', type: { name: 'uuid' } }]);
  });
});
