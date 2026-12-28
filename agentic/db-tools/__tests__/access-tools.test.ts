import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { AnyHarnessTool } from '@agentic-kit/harness';
import { buildSchema, graphqlSync } from 'graphql';
import { allNodeTypes, type FieldDefault, policyNodeTypes } from 'node-type-registry';

import { accessFindings, COLUMN_LIMIT_NODE, constructiveDbTools, constructiveGateDeps, explainPolicy, fieldsAddedByNodes, TABLE_NEEDS, type TableAccessInput } from '../src';
import { configureHost, getHost } from '../src/host';
import { APP_PUBLIC_PHYSICAL, DATABASE_ID, type FakeBackend, type GraphQLAnswer, projectAnswer, type SeenRequest, startFakeBackend, tenantMetaAnswer, testEndpointHost, writeBinding, writeEndpointsFile } from './fake-backend';
import { expectTextNamesNoTool, suggests } from './follow-up';

type SentPolicy = { $type: string; privileges?: string[]; permissive?: boolean; policy_role?: string; policy_name?: string; data?: Record<string, unknown> };
type Sent = { policies?: SentPolicy[]; grants?: Array<{ roles: string[]; privileges: unknown[][] }>; nodes?: Array<string | { $type: string; data?: object }>; owns?: string[] };

const ALL = ['select', 'insert', 'update', 'delete'];
const TEAM_DATA = { entity_field: 'entity_id', membership_type: 2 };
// The rule sets the tests store on "posts" and send: a team's table, one of the person who made the row, and a team's
// table whose rows only their author changes.
const TEAM = [
  { $type: 'AuthzEntityMembership', privileges: ALL, data: TEAM_DATA },
  { $type: 'AuthzNotReadOnly', privileges: ['insert', 'update', 'delete'], permissive: false, data: TEAM_DATA },
];
const PRIVATE = [{ $type: 'AuthzAppMemberOwner', privileges: ALL, data: { owner_field: 'owner_id' } }];
const TEAM_AUTHORS = [
  { $type: 'AuthzEntityMembership', privileges: ['select'], data: TEAM_DATA },
  { $type: 'AuthzMemberOwner', privileges: ['insert', 'update', 'delete'], data: { owner_field: 'owner_id', ...TEAM_DATA } },
  { $type: 'AuthzNotReadOnly', privileges: ['insert', 'update', 'delete'], permissive: false, data: TEAM_DATA },
];
const OWN_READS = [{ $type: 'AuthzDirectOwner', privileges: ['select'], data: { entity_field: 'owner_id' } }];

// The name the backend gives a policy row: the role's first four letters, the privilege's first three, and the
// rule's name, its type without "Authz" unless it gives one.
const rowName = (policy: { $type: string; policy_role?: string; policy_name?: string }, privilege: string) =>
  `${(policy.policy_role ?? 'authenticated').slice(0, 4)}_${privilege.toLowerCase().slice(0, 3)}_${policy.policy_name ?? policy.$type.replace(/^Authz/, '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()}`;

// The team rule beside which the backend adds its own read-only limit, when the change grants writes.
const teamRuleOf = (policies: SentPolicy[]) => policies.find((policy) => policy.$type === 'AuthzEntityMembership' && Number(policy.data?.membership_type) >= 2 && policy.data?.entity_field);

// What the backend stores for a table built with these rules and the grants that write: one policy row per privilege,
// and beside a team rule its own read-only limit too.
function storedPolicies(rules: SentPolicy[]) {
  const policies = [...rules];
  const team = teamRuleOf(rules);
  if (team) {
    policies.push({ $type: 'AuthzNotReadOnly', privileges: ['insert', 'update', 'delete'], permissive: false, policy_name: 'read_only_restriction', data: { entity_field: team.data.entity_field, membership_type: team.data.membership_type } });
  }
  return policies.flatMap((policy) =>
    (policy.privileges ?? []).map((privilege) => ({
      tableId: 't1',
      name: rowName(policy, privilege),
      policyType: policy.$type,
      privilege: privilege.toUpperCase(),
      permissive: policy.permissive ?? true,
      granteeName: 'authenticated',
      disabled: false,
      data: policy.data ?? {},
      withCheck: privilege === 'update' ? withCheck : null,
    })),
  );
}
const GRANT_ROWS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].map((privilege) => ({
  tableId: 't1',
  privilege,
  granteeName: 'authenticated',
  fieldIds: null as string[] | null,
  isGrant: true,
}));
const GRANTS = [{ roles: ['authenticated'], privileges: [['select', '*'], ['insert', '*'], ['update', '*'], ['delete', '*']] }];

type Field = { id: string; name: string; tableId: string; type: { name: string }; isRequired: boolean; defaultValue: unknown };
const TITLE: Field = { id: 'f1', name: 'title', tableId: 't1', type: { name: 'text' }, isRequired: false, defaultValue: null };
let stored: { rules: SentPolicy[]; useRls: boolean; fields: Field[] };
// The rows of "posts" the person signed in to the app sees, and the errors the provision answers with.
let rowsSeen: number;
let provisionErrors: unknown[] | undefined;
// The WITH CHECK override the update policies are stored with.
let withCheck: Record<string, unknown> | null;
// What the backend does when a provision returns: the policy rows it then holds, or that it cannot be read.
let afterProvision: (() => void) | undefined;
let livePolicies: unknown[] | undefined;
let policiesFail: boolean;
let policiesSignedOut: boolean;
// How many reads of the policies fail before one passes.
let policyFailures: number;
let policyFailure: GraphQLAnswer;
let grantRows: typeof GRANT_ROWS;
// The tables the backend has beside "posts": the users table lives in a schema of its module, not in the app's own (schema-1).
let otherTables: Array<{ id: string; name: string; category: string; schemaId: string }>;
// The foreign keys of other tables, each with the table it points at.
let foreignKeys: Array<{ tableId: string; refTableId: string; fieldIds: string[]; table: { name: string } }>;
// The tables a node of another table made (a history table, for example), as the backend records each.
let derives: Array<{ tableId: string; kind: string; sourceTable: { name: string } }>;
let backend: FakeBackend;
let cwd: string;

const metaTable = (name: string, all: string, fields: string[]) => ({
  name,
  query: { all },
  inflection: { tableType: name },
  fields: fields.map((field) => ({ name: field, isNotNull: false, hasDefault: false, type: { gqlType: 'String', isArray: false } })),
});

const policyRow = (policy: SentPolicy, privilege: string) => ({
  tableId: 't1',
  name: rowName(policy, privilege),
  policyType: policy.$type,
  privilege: privilege.toUpperCase(),
  permissive: policy.permissive ?? true,
  granteeName: policy.policy_role ?? 'authenticated',
  disabled: false,
  data: policy.data ?? {},
  withCheck: null as Record<string, unknown> | null,
});

// What the backend holds once a secure_table_provision runs: the policies it was sent (in place of the table's own
// with owns), the read-only limit the backend adds beside a team rule when the call grants a write, the
// grants it was sent, and the columns of its nodes. A policy name the table has twice fails the whole call, as
// PostgreSQL refuses it.
function provisioned(sent: Sent): string | undefined {
  const rows = (sent.policies ?? []).flatMap((policy) => (policy.privileges ?? []).map((privilege) => policyRow(policy, privilege)));
  const team = teamRuleOf(sent.policies ?? []);
  const covered = new Set(
    (sent.policies ?? [])
      .filter((policy) => policy.$type === 'AuthzNotReadOnly' && policy.permissive === false)
      .flatMap((policy) => (policy.privileges ?? []).map((privilege) => privilege.toLowerCase())),
  );
  const effectiveGrants = sent.owns?.includes('policies')
    ? [...grantRows.map((row) => row.privilege.toLowerCase()), ...(sent.grants ?? []).flatMap((grant) => grant.privileges.map(([privilege]) => String(privilege).toLowerCase()))]
    : (sent.grants ?? []).flatMap((grant) => grant.privileges.map(([privilege]) => String(privilege).toLowerCase()));
  const writes = [...new Set(effectiveGrants)].filter((privilege) => ['insert', 'update', 'delete'].includes(privilege) && !covered.has(privilege));
  if (team && writes.length) {
    const data = { entity_field: team.data.entity_field, membership_type: team.data.membership_type };
    rows.push(...writes.map((privilege) => policyRow({ $type: 'AuthzNotReadOnly', permissive: false, policy_name: 'read_only_restriction', data }, privilege)));
  }
  const after = (sent.owns?.includes('policies') ? rows : [...(livePolicies ?? storedPolicies(stored.rules)), ...rows]) as Array<{ name: string }>;
  const twice = after.find((row, index) => after.findIndex((other) => other.name === row.name) !== index);
  if (twice) return `policy "${twice.name}" for table "posts" already exists`;
  livePolicies = after;
  if (sent.grants) {
    const sentRows = sent.grants.flatMap((grant) => grant.roles.flatMap((role) => grant.privileges.map(([privilege]) => ({ ...GRANT_ROWS[0], privilege: String(privilege).toUpperCase(), granteeName: role }))));
    grantRows = sent.owns?.includes('grants') ? sentRows : [...grantRows, ...sentRows];
  }
  for (const column of fieldsAddedByNodes(sent.nodes ?? []).fields) {
    if (stored.fields.some((field) => field.name === column.name)) continue;
    const defaultValue = column.default === null || column.default === 'unknown' ? null : column.default;
    stored.fields = [...stored.fields, { id: `f-${column.name}`, name: column.name, tableId: 't1', type: { name: column.type }, isRequired: !column.nullable, defaultValue }];
  }
}

const appSchema = buildSchema(`
  type Query { visiblePosts(first: Int): PostConnection }
  type PostConnection { nodes: [Post!]!, totalCount: Int! }
  type Post { id: ID!, title: String }
`);

function answer({ host, query, variables }: SeenRequest): GraphQLAnswer {
  // The rows of "posts" on the database's own API.
  if (host.startsWith('api-mydb.')) {
    const meta = tenantMetaAnswer(query, [{ ...metaTable('Post', 'visiblePosts', ['id', 'title']), tableName: 'posts' }]);
    if (meta) return meta;
    const { data, errors } = graphqlSync({
      schema: appSchema,
      source: query,
      variableValues: variables,
      rootValue: { visiblePosts: { nodes: Array.from({ length: rowsSeen }, () => ({})) } },
    });
    return { data, errors: errors && [...errors] };
  }
  if (/\bcreateSecureTableProvision\b/.test(query)) {
    if (provisionErrors) return { data: { createSecureTableProvision: null }, errors: provisionErrors };
    if (afterProvision) afterProvision();
    else {
      const refused = provisioned((variables.input as { secureTableProvision: Sent }).secureTableProvision);
      if (refused) return { data: { createSecureTableProvision: null }, errors: [{ message: refused, extensions: { code: 'DUPLICATE_OBJECT' } }] };
    }
    return { data: { createSecureTableProvision: { secureTableProvision: { id: 'stp-1', tableId: 't1', tableName: 'posts' } } } };
  }
  // A blueprint build, which makes its tables at once.
  if (/createBlueprint\b/.test(query)) return { data: { createBlueprint: { blueprint: { id: 'bp-1', name: 'notes_1' } } } };
  if (/constructBlueprint/.test(query)) return { data: { constructBlueprint: { result: 'bc-1' } } };
  if (/blueprintConstructions\b/.test(query)) return { data: { blueprintConstructions: { nodes: [{ status: 'constructed', tableMap: { notes: 't9' } }] } } };
  if (/\bentityTypeProvisions\b/.test(query) && /\boutEntityTableId\b/.test(query)) {
    return { data: { entityTypeProvisions: { nodes: [{ name: 'channel', outEntityTableId: 't-channels' }] } } };
  }
  if (/\bentityTypeProvisions\b/.test(query)) return { data: { entityTypeProvisions: { nodes: [{ id: 'et-1', prefix: 'channel', outMembershipType: 3 }] } } };
  if (/\bapis\b/.test(query)) return { data: { apis: { nodes: [{ roleName: 'authenticated', anonRole: 'anonymous' }, { roleName: 'app_member', anonRole: null }] } } };
  if (/\bforeignKeyConstraints\b/.test(query)) {
    const where = variables.where as { refTableId: { equalTo: string } };
    return { data: { foreignKeyConstraints: { nodes: foreignKeys.filter((key) => key.refTableId === where.refTableId.equalTo) } } };
  }
  if (/\bderives\b/.test(query)) return { data: { derives: { nodes: derives } } };
  if (/\btableGrants\b/.test(query)) return { data: { tableGrants: { nodes: grantRows } } };
  if (/\bpolicies\b/.test(query)) {
    if (policiesFail || policyFailures-- > 0) return policyFailure;
    if (policiesSignedOut) return { data: null, errors: [{ message: 'Sign in to continue.', extensions: { code: 'UNAUTHENTICATED', class: 'public' } }] };
    return { data: { policies: { nodes: livePolicies ?? storedPolicies(stored.rules) } } };
  }
  if (/\bfields\b/.test(query)) {
    return { data: { fields: { nodes: stored.fields } } };
  }
  if (/\btables\b/.test(query)) {
    type Match = { schemaId?: { equalTo: string }; name?: { in?: string[]; equalTo?: string }; category?: { equalTo: string } };
    const where = variables.where as Match & { or?: Match[] };
    const matches = (table: (typeof otherTables)[number], part: Match) =>
      (!part.schemaId || table.schemaId === part.schemaId.equalTo) &&
      (!part.category || table.category === part.category.equalTo) &&
      (!part.name?.in || part.name.in.includes(table.name)) &&
      (!part.name?.equalTo || table.name === part.name.equalTo);
    const tables = [{ id: 't1', name: 'posts', category: 'APP', schemaId: 'schema-1' }, ...otherTables]
      .filter((table) => matches(table, where) && (!where.or || where.or.some((part) => matches(table, part))));
    return { data: { tables: { nodes: tables.map((table) => ({ ...table, useRls: stored.useRls })) } } };
  }
  return { data: {} };
}

beforeEach(async () => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-access-'));
  writeBinding(cwd, { database: { id: DATABASE_ID, name: 'mydb' } });
  stored = { rules: TEAM, useRls: true, fields: [TITLE] };
  rowsSeen = 0;
  provisionErrors = undefined;
  withCheck = null;
  afterProvision = undefined;
  livePolicies = undefined;
  policiesFail = false;
  policiesSignedOut = false;
  policyFailures = 0;
  policyFailure = { data: null, errors: [{ message: 'connect ECONNREFUSED', extensions: { code: 'NETWORK' } }] };
  grantRows = GRANT_ROWS;
  otherTables = [];
  derives = [];
  foreignKeys = [];
  backend = await startFakeBackend((request) => projectAnswer(request.query, 'ME') ?? answer(request));
  writeEndpointsFile(cwd, backend.endpoint('api-mydb.localhost'));
  configureHost({
    ...testEndpointHost(),
    account: () => ({ userId: 'ME', accessToken: 'account-bearer' }),
    backendConfig: () => ({ apiEndpoint: backend.endpoint(), modulesEndpoint: backend.endpoint('modules.localhost') }),
    previewToken: async () => ({ accessToken: 'app-user-token', userId: 'U1' }),
  });
});
afterEach(async () => {
  rmSync(cwd, { recursive: true, force: true });
  await backend.close();
});

const tool = (name: string): AnyHarnessTool => constructiveDbTools.find((candidate) => candidate.name === name);
const run = (name: string, params: Record<string, unknown>) => tool(name).execute(tool(name).parameters.parse(params), { cwd });
const provisions = () => backend.requests.filter(({ query }) => /createSecureTableProvision/.test(query));

// The input the tools must read for "posts": its live policies, grants, row security and columns.
function liveInput(given: SentPolicy[], rls = true): TableAccessInput {
  const rules = new Map<string, TableAccessInput['policies'][number]>();
  for (const row of storedPolicies(given)) {
    const key = JSON.stringify([row.policyType, row.permissive, row.data]);
    const rule = rules.get(key) ?? { type: row.policyType, privileges: [], permissive: row.permissive, role: 'authenticated', data: row.data };
    rule.privileges.push(row.privilege.toLowerCase() as never);
    rules.set(key, rule);
  }
  return { policies: [...rules.values()], grants: GRANTS, rls_enabled: rls, fields: stored.fields.map((field) => ({ name: field.name, required: field.isRequired, default: (field.defaultValue as FieldDefault | null) ?? null, type: field.type.name })) };
}

const wordsOf = (rules: SentPolicy[]) => rules.map((rule) => explainPolicy(rule.$type, rule.data ?? {}));
type Planned = {
  access: Array<{
    before?: { rules: Array<{ $type: string; words: string; permissive: boolean }> };
    after: { rules: Array<{ $type: string; words: string; permissive: boolean }>; grants: string[]; rowSecurity: boolean };
    columnsAdded?: unknown[];
    columnsReused?: unknown[];
    failsIfRows?: string[];
    notes?: string[];
    findingsAdded: Array<{ id: string; level: string; columns?: string[]; details?: string[] }>;
    findingsRemoved: unknown[];
  }>;
};
const planOf = async (toolName: string, input: Record<string, unknown>) => ((await constructiveGateDeps().precondition(toolName, input, cwd)) as unknown as Planned).access[0];

describe('describe_schema', () => {
  beforeEach(() => {
    otherTables = [{ id: 't2', name: 'comments', category: 'APP', schemaId: 'schema-1' }];
  });

  it('shows one table, in the shape it has among all the tables', async () => {
    const all = await run('describe_schema', {});
    const one = await run('describe_schema', { table_name: 'posts' });

    expect(all.details.tables.map((table: { name: string }) => table.name)).toEqual(['posts', 'comments']);
    expect(one.details).toEqual({ tables: [all.details.tables[0]] });
    expect((one.content[0] as { text: string }).text).toBe((all.content[0] as { text: string }).text.split('\n\n')[0]);
  });

  it('shows the min, max and regexp of a field after its type and default', async () => {
    stored.fields = [TITLE, { ...TITLE, id: 'f2', name: 'rating', type: { name: 'integer' }, min: 1, max: 5 } as Field, { ...TITLE, id: 'f3', name: 'code', regexp: '^[A-Z]{3}$' } as Field];

    const result = await run('describe_schema', { table_name: 'posts' });

    const text = (result.content[0] as { text: string }).text;
    expect(text).toMatch(/\n +rating +integer +min 1, max 5\n/);
    expect(text).toMatch(/\n +code +text +regexp \^\[A-Z\]\{3\}\$\n/);
    expect(result.details.tables[0].fields).toEqual([
      { name: 'title', type: 'text', isRequired: false, defaultValue: null },
      { name: 'rating', type: 'integer', isRequired: false, defaultValue: null, min: 1, max: 5 },
      { name: 'code', type: 'text', isRequired: false, defaultValue: null, regexp: '^[A-Z]{3}$' },
    ]);
  });

  it('refuses a table that is not there, with the call that shows every table', async () => {
    const result = await run('describe_schema', { table_name: 'post' });

    expect(result.failure).toMatchObject({ code: 'not-found', message: expect.stringContaining('"post"'), calls: [suggests('describe_schema', {})] });
  });
});

describe('a table that a node of another table made', () => {
  beforeEach(() => {
    otherTables = [
      { id: 't3', name: 'posts_history', category: 'MODULE', schemaId: 'schema-1' },
      { id: 't4', name: 'emails', category: 'MODULE', schemaId: 'schema-emails' },
    ];
    derives = [{ tableId: 't3', kind: 'history', sourceTable: { name: 'posts' } }];
  });

  it('describe_schema: lists it beside the app tables with the node and the table that made it, and leaves out the tables of modules', async () => {
    const result = await run('describe_schema', {});

    expect(result.details.tables.map((table: { name: string }) => table.name)).toEqual(['posts', 'posts_history']);
    expect(result.details.tables[1].derivedFrom).toEqual({ table: 'posts', kind: 'history', node: 'DataHistory' });
    expect((result.content[0] as { text: string }).text).toMatch(/^posts_history {2}\(made by the DataHistory node of posts\)$/m);
  });

  it('explain_access: explains its rules, and says they are copies of the rules of the table it was made for, which change there', async () => {
    const result = await run('explain_access', { table_name: 'posts_history' });

    expect(result.failure).toBeUndefined();
    expect((result.content[0] as { text: string }).text).toContain(
      'posts_history\n  made by the DataHistory node of posts: the backend copies the rules of posts to it and keeps the copies in step, so change the rules of posts.',
    );
  });

  it('describe_schema and explain_access: mark the entity table of an entity type with it, and leave out a table of the backend\'s own in the app schema', async () => {
    otherTables = [
      { id: 't-channels', name: 'channels', category: 'CORE', schemaId: 'schema-1' },
      { id: 't6', name: 'backend_own', category: 'CORE', schemaId: 'schema-1' },
    ];

    const schema = await run('describe_schema', {});
    expect(schema.details.tables.map((table: { name: string }) => table.name)).toEqual(['posts', 'channels']);
    expect(schema.details.tables[1].entityType).toBe('channel');
    expect((schema.content[0] as { text: string }).text).toMatch(/^channels {2}\(made by the entity type channel\)$/m);

    const explained = await run('explain_access', { table_name: 'channels' });
    expect((explained.content[0] as { text: string }).text).toContain('channels\n  made by the entity type channel, as its entity table.');
  });

  it.each(['set_access', 'add_policies'])('%s: refuses the entity table of an entity type, whose rules the type made, with the explain of the table and the list of the types, and sends nothing', async (tool) => {
    otherTables = [{ id: 't-channels', name: 'channels', category: 'CORE', schemaId: 'schema-1' }];

    const result = await run(tool, { table_name: 'channels', policies: [{ $type: 'AuthzAllowAll', privileges: ['select'] }] });

    expect(result.failure).toMatchObject({
      code: 'unsupported',
      message: expect.stringMatching(/entity type channel made .*channels.* and its rules/),
      calls: [suggests('explain_access', { table_name: 'channels' }), suggests('list_entity_types', {})],
    });
    expect(provisions()).toEqual([]);
  });

  it('set_access: refuses it with the call that shows the rules of the table it was made for, and sends nothing', async () => {
    const result = await run('set_access', { table_name: 'posts_history', policies: [{ $type: 'AuthzAllowAll', privileges: ['select'] }] });

    expect(result.failure).toMatchObject({
      code: 'unsupported',
      message: expect.stringContaining('made by the DataHistory node of posts'),
      calls: [suggests('explain_access', { table_name: 'posts' })],
    });
    expect(provisions()).toEqual([]);
  });
});

describe('explain_access', () => {
  const risksOf = (name: string) => allNodeTypes.find((node) => node.name === name).risks ?? [];

  it('gives each stored rule in words, the grants, row security and the findings, and no answer about people', async () => {
    const result = await run('explain_access', { table_name: 'posts' });

    expect(result.failure).toBeUndefined();
    const [table] = result.details.tables;
    expect(table).toEqual({
      name: 'posts',
      rules: [
        { $type: 'AuthzEntityMembership', privileges: ALL, permissive: true, policy_role: 'authenticated', words: explainPolicy('AuthzEntityMembership', TEAM_DATA), risks: risksOf('AuthzEntityMembership'), data: TEAM_DATA },
        { $type: 'AuthzNotReadOnly', privileges: ['insert', 'update', 'delete'], permissive: false, policy_role: 'authenticated', words: explainPolicy('AuthzNotReadOnly', TEAM_DATA), risks: risksOf('AuthzNotReadOnly'), data: TEAM_DATA },
      ],
      grants: ['select, insert, update and delete to authenticated'],
      rowSecurity: true,
      findings: accessFindings(liveInput(TEAM)),
    });
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining(`rule (select, insert, update, delete): ${explainPolicy('AuthzEntityMembership', TEAM_DATA)}`) });
  });

  it('ends its text with how the person tests the rules, which these tools cannot do for lack of app users', async () => {
    const result = await run('explain_access', { table_name: 'posts' });

    expect((result.content[0] as { text: string }).text.split('\n').at(-1)).toMatch(/person .* two app users.*these tools cannot create an app user/);
  });

  it('ends its text with the host\'s own way to test the rules as app users, when the host has one', async () => {
    const hint = 'Make two users of the app with the host, then try the table as each.';
    configureHost({ ...getHost(), testRulesHint: hint });

    const result = await run('explain_access', { table_name: 'posts' });

    const lines = (result.content[0] as { text: string }).text.split('\n');
    expect(lines.at(-1)).toBe(hint);
    expect(lines.join('\n')).not.toContain('these tools cannot create an app user');
  });

  it('gives beside each rule the risks of its types, a composite\'s own and its parts\', and says each risk once in the text', async () => {
    stored.rules = [
      ...PRIVATE,
      { $type: 'AuthzComposite', privileges: ['select'], policy_name: 'either', data: { OR: [{ AuthzAppMembership: {} }, { AuthzPublishable: {} }] } },
    ];

    const result = await run('explain_access', { table_name: 'posts' });

    const [owner, composite] = result.details.tables[0].rules;
    expect(owner.risks).toEqual(risksOf('AuthzAppMemberOwner'));
    expect(composite.risks).toEqual([...new Set([...risksOf('AuthzComposite'), ...risksOf('AuthzAppMembership'), ...risksOf('AuthzPublishable')])]);
    const { text } = result.content[0] as { text: string };
    expect(text).toContain('New app members start unapproved');
    for (const risk of new Set([...owner.risks, ...composite.risks])) expect(text.split(`risk: ${risk}`).length - 1).toBe(1);
  });

  it.each([
    ['explain_access', {}],
    ['set_access', { policies: PRIVATE }],
  ])('%s: a rule type given as the table says it is a rule type, and sends to that type before the tables', async (name, extra) => {
    const result = await run(name, { table_name: 'AuthzDirectOwner', ...extra });

    expect(result.failure).toMatchObject({
      code: 'not-found',
      message: expect.stringContaining('"AuthzDirectOwner" is a rule type, not a table'),
      calls: [suggests('describe_policy_type', { type: 'AuthzDirectOwner' }), suggests('describe_schema', {})],
    });
  });

  describe('a table the tools list outside the app\'s own schema', () => {
    beforeEach(() => {
      otherTables = [{ id: 't-users', name: 'users', category: 'MODULE', schemaId: 'schema-users' }];
    });

    it('explain_access reads it by the name every list gives it', async () => {
      const listed = await run('explain_access', {});
      expect(listed.details.tables.map((table: { name: string }) => table.name)).toContain('users');

      const result = await run('explain_access', { table_name: 'users' });

      expect(result.failure).toBeUndefined();
      expect(result.details.tables.map((table: { name: string }) => table.name)).toEqual(['users']);
    });

    it.each([
      ['set_access', PRIVATE],
      ['add_policies', OWN_READS],
    ])('%s says plainly that it changes only the rules of the app\'s own tables, sends nothing, and points to the read of its rules', async (name, policies) => {
      const result = await run(name, { table_name: 'users', policies });

      expect(result.failure).toMatchObject({
        code: 'unsupported',
        message: expect.stringContaining('"users" is not one of the app\'s own tables'),
        calls: [suggests('explain_access', { table_name: 'users' })],
      });
      expectTextNamesNoTool(result.failure);
      expect(provisions()).toEqual([]);
    });

    it.each<[string, Record<string, unknown>]>([
      ['delete_table', { table_name: 'users' }],
      ['create_field', { table_name: 'users', field_name: 'nickname', type: 'text' }],
      ['update_field', { table_name: 'users', field_name: 'email', new_name: 'mail' }],
      ['retype_field', { table_name: 'users', field_name: 'email', type: 'citext' }],
      ['delete_field', { table_name: 'users', field_name: 'email' }],
      ['add_relation', { source_table: 'users', target_table: 'posts', field_name: 'post_id' }],
    ])('%s %j says the table is not one of the app\'s own, changes nothing, and points to the owner column instead of the schema read', async (name, params) => {
      const result = await run(name, params);

      expect(result.failure).toMatchObject({
        code: 'unsupported',
        message: expect.stringContaining('"users" is not one of the app\'s own tables'),
        calls: [suggests('describe_policy_type', { type: 'AuthzDirectOwner' })],
      });
      expectTextNamesNoTool(result.failure);
      expect(backend.requests.some(({ query }) => /^\s*mutation/.test(query))).toBe(false);
    });

    it('add_relation links a table of the app\'s own to users, with no action on delete', async () => {
      const result = await run('add_relation', { source_table: 'posts', target_table: 'users', field_name: 'assignee_id' });

      expect(result.failure).toBeUndefined();
      const created = backend.requests.find(({ query }) => /createBlueprint\b/.test(query));
      expect((created.variables.input as { blueprint: { definition: { relations: unknown[] } } }).blueprint.definition.relations).toEqual([
        expect.objectContaining({ $type: 'RelationBelongsTo', source_table: 'posts', target_table: 'users', field_name: 'assignee_id', delete_action: 'a' }),
      ]);
    });

    it('add_relation many_to_many gives the junction table the grants of a new table, and its plan shows them and that no rule lets anyone in yet', async () => {
      otherTables = [{ id: 't2', name: 'tags', category: 'APP', schemaId: 'schema-1' }];
      const input = { relation_type: 'many_to_many', source_table: 'posts', target_table: 'tags', junction_table_name: 'post_tags' };

      const planned = await planOf('add_relation', input);
      const result = await run('add_relation', input);

      expect(planned).toMatchObject({ table: 'post_tags', after: { grants: ['select, insert, update and delete to authenticated'], rules: [] } });
      expect(planned.findingsAdded.map((finding) => finding.id)).toEqual(['granted-without-policy']);
      expect(result.failure).toBeUndefined();
      const created = backend.requests.find(({ query }) => /createBlueprint\b/.test(query));
      expect((created.variables.input as { blueprint: { definition: { relations: unknown[] } } }).blueprint.definition.relations).toEqual([expect.objectContaining({ junction_table_name: 'post_tags', grants: GRANTS })]);
    });

    it('add_relation from users says the relation can end at users', async () => {
      const result = await run('add_relation', { source_table: 'users', target_table: 'posts', field_name: 'post_id' });

      expect(result.failure?.message).toMatch(/It can end at this table: give it as the target\.$/);
    });
  });

  it('shows a required column no rule sets while it is true, from the field facts it passes', async () => {
    stored.rules = PRIVATE;
    stored.fields = [TITLE, { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null }];

    const result = await run('explain_access', { table_name: 'posts' });

    expect(result.details.tables[0].findings).toContainEqual(expect.objectContaining({ id: 'required-column-not-set', columns: ['entity_id'] }));
  });

  it('passes the WITH CHECK override of an update policy', async () => {
    withCheck = { $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } };

    const result = await run('explain_access', { table_name: 'posts' });

    const read = backend.requests.find(({ query }) => /\bpolicies\b/.test(query));
    expect(read.query).toMatch(/\bwithCheck\b/);
    expect(result.details.tables[0].rules.some((rule: { with_check?: unknown }) => rule.with_check)).toBe(true);
  });

  it('says row security is off, and finds that the rules do not apply', async () => {
    stored.useRls = false;

    const result = await run('explain_access', {});

    expect(result.details.tables[0].rowSecurity).toBe(false);
    expect(result.details.tables[0].findings).toContainEqual(expect.objectContaining({ id: 'policies-without-row-security' }));
  });
});

describe('set_access', () => {
  it('plans the rules now and after from the live table, then replaces the rules in one provision', async () => {
    stored.rules = PRIVATE;
    const input = { table_name: 'posts', policies: TEAM };

    const ready = await constructiveGateDeps().precondition('set_access', input, cwd);
    const result = await run('set_access', input);

    expect(ready).toMatchObject({ kind: 'ready', target: { kind: 'database' } });
    const access = (ready as unknown as Planned).access[0];
    expect(access.before.rules.map((rule) => rule.words)).toEqual(wordsOf(PRIVATE));
    expect(access.after.rules.map((rule) => rule.words)).toEqual(wordsOf(TEAM));
    expect(result.failure).toBeUndefined();
    expect(provisions().map(({ variables }) => (variables.input as { secureTableProvision: unknown }).secureTableProvision)).toEqual([
      expect.objectContaining({
        databaseId: DATABASE_ID,
        tableId: 't1',
        owns: ['policies'],
        nodes: [{ $type: 'DataEntityMembership', data: { entity_field_name: 'entity_id' } }],
        policies: TEAM.map((rule) => ({ ...rule, policy_role: 'authenticated' })),
      }),
    ]);
  });

  it('replaces only the policies with a list of rules, and keeps the grants', async () => {
    const policies = [{ $type: 'AuthzAllowAll', privileges: ['select'] }];

    const result = await run('set_access', { table_name: 'posts', policies });

    expect(result.failure).toBeUndefined();
    const sent = (provisions()[0].variables.input as { secureTableProvision: Record<string, unknown> }).secureTableProvision;
    expect(sent).toMatchObject({ owns: ['policies'], policies });
    expect(sent.grants).toBeUndefined();
  });

  it('plans a required column the new access leaves unset from the finding of the after state, and gives the calls that fix it', async () => {
    stored.fields = [TITLE, { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null }];
    const input = { table_name: 'posts', policies: PRIVATE };

    const planned = await planOf('set_access', input);
    const result = await run('set_access', input);

    expect(planned.findingsAdded).toContainEqual(expect.objectContaining({ id: 'required-column-not-set', level: 'medium', columns: ['entity_id'] }));
    expect(result.calls).toEqual([
      suggests('update_field', { table_name: 'posts', field_name: 'entity_id', is_required: false }),
      suggests('delete_field', { table_name: 'posts', field_name: 'entity_id' }),
    ]);
    expect(result.details.message).toContain('entity_id is required and no rule sets it now: make it optional, or drop it.');
    expectTextNamesNoTool({ message: result.details.message, calls: result.calls });
  });

  it('adds the columns a list of rules needs, and refuses one whose column its Data node cannot add', async () => {
    const policies = [{ $type: 'AuthzDirectOwner', privileges: ['select'], data: { entity_field: 'author_id' } }];

    const result = await run('set_access', { table_name: 'posts', policies });
    const refused = await run('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzMemberOwner', privileges: ['select'], data: { owner_field: 'manager_id', membership_type: 2 } }] });

    expect(result.failure).toBeUndefined();
    const sent = (provisions()[0].variables.input as { secureTableProvision: { nodes: unknown[] } }).secureTableProvision;
    expect(sent.nodes).toEqual([{ $type: 'DataDirectOwner', data: { owner_field_name: 'author_id' } }]);
    expect(refused.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('always adds "owner_id"') });
    expect(provisions()).toHaveLength(1);
  });

  it('sends no Data node for a rule whose columns the table has, and refuses one whose missing column its Data node would add under another name', async () => {
    const uuid = (id: string, name: string): Field => ({ id, name, tableId: 't1', type: { name: 'uuid' }, isRequired: false, defaultValue: null });
    const chart = [{ $type: 'AuthzOrgHierarchy', privileges: ['select'], data: { direction: 'down', anchor_field: 'owner_id', entity_field: 'org_id' } }];
    stored.fields = [TITLE, uuid('f2', 'org_id'), uuid('f3', 'owner_id')];

    const result = await run('set_access', { table_name: 'posts', policies: chart });
    stored.fields = [TITLE, uuid('f2', 'org_id')];
    const refused = await run('set_access', { table_name: 'posts', policies: chart });

    expect(result.failure).toBeUndefined();
    expect((provisions()[0].variables.input as { secureTableProvision: { nodes: unknown[] } }).secureTableProvision.nodes).toEqual([]);
    expect(refused.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining('add "owner_id" to the table first') });
    expect(provisions()).toHaveLength(1);
  });

  it('includes an explicit read-only limit beside a team rule for the table\'s write grants', async () => {
    stored.rules = PRIVATE;
    const input = { table_name: 'posts', policies: [{ $type: 'AuthzEntityMembership', privileges: ['select', 'update'], data: TEAM_DATA }] };

    const planned = await planOf('set_access', input);
    const result = await run('set_access', input);

    expect(result.failure).toBeUndefined();
    expect(planned.notes).toContain('A read-only limit is included beside the team rule, for the writes the table grants.');
    expect(planned.after.rules).toContainEqual(expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false }));
    const sent = (provisions()[0].variables.input as { secureTableProvision: { policies: SentPolicy[] } }).secureTableProvision.policies;
    expect(sent).toContainEqual(expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false, privileges: ['insert', 'update', 'delete'], data: TEAM_DATA }));
  });

  it('merges uncovered writes into an existing matching AuthzNotReadOnly, ignores a different team\'s limit, and avoids read_only_restriction name collisions', async () => {
    stored.rules = PRIVATE;
    const partial = await run('set_access', {
      table_name: 'posts',
      policies: [
        { $type: 'AuthzEntityMembership', privileges: ['select', 'insert', 'update', 'delete'], data: TEAM_DATA },
        { $type: 'AuthzNotReadOnly', privileges: ['insert'], permissive: false, data: TEAM_DATA },
      ],
    });
    expect(partial.failure).toBeUndefined();
    const partialSent = (provisions()[0].variables.input as { secureTableProvision: { policies: SentPolicy[] } }).secureTableProvision.policies;
    expect(partialSent.filter((p) => p.$type === 'AuthzNotReadOnly')).toEqual([
      expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false, privileges: ['insert', 'update', 'delete'], data: TEAM_DATA }),
    ]);

    const otherTeam = await run('set_access', {
      table_name: 'posts',
      policies: [
        { $type: 'AuthzEntityMembership', privileges: ['select', 'insert', 'update', 'delete'], data: TEAM_DATA },
        { $type: 'AuthzNotReadOnly', privileges: ['insert', 'update', 'delete'], permissive: false, data: { entity_field: 'owner_id', membership_type: 3 } },
      ],
    });
    expect(otherTeam.failure).toBeUndefined();
    const otherTeamSent = (provisions()[1].variables.input as { secureTableProvision: { policies: SentPolicy[] } }).secureTableProvision.policies;
    expect(otherTeamSent).toContainEqual(expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false, privileges: ['insert', 'update', 'delete'], data: TEAM_DATA }));

    const colliding = await run('set_access', {
      table_name: 'posts',
      policies: [
        { $type: 'AuthzEntityMembership', privileges: ['select', 'insert', 'update', 'delete'], policy_name: 'read_only_restriction', data: TEAM_DATA },
      ],
    });
    expect(colliding.failure).toBeUndefined();
    const collidingSent = (provisions()[2].variables.input as { secureTableProvision: { policies: SentPolicy[] } }).secureTableProvision.policies;
    const generated = collidingSent.find((p) => p.$type === 'AuthzNotReadOnly');
    expect(generated).toBeDefined();
    expect(generated?.policy_name).toBeUndefined();
  });
});

describe('what an access change does to the table', () => {
  const ENTITY_ID = { name: 'entity_id', type: 'uuid', required: true, default: null as string | null };

  it('lists the columns the rules add, and says the change fails if the table has rows this tool cannot see', async () => {
    stored.rules = PRIVATE;

    const planned = await planOf('set_access', { table_name: 'posts', policies: TEAM });

    expect(planned.columnsAdded).toEqual([ENTITY_ID]);
    expect(planned.failsIfRows).toEqual(['entity_id']);
  });

  it('blocks before any change when the person signed in to the app sees a row, and gives the fix', async () => {
    stored.rules = PRIVATE;
    rowsSeen = 1;
    const input = { table_name: 'posts', policies: TEAM };

    const ready = await constructiveGateDeps().precondition('set_access', input, cwd);
    const result = await run('set_access', input);

    expect(ready).toEqual({ kind: 'blocked', failure: result.failure });
    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('has rows, and the change adds the required column entity_id with no value for them'),
      calls: [suggests('create_field', { table_name: 'posts', field_name: 'entity_id', type: 'uuid', is_required: false })],
    });
    expectTextNamesNoTool(result.failure);
    expect(provisions()).toEqual([]);
    const reads = backend.requests.filter(({ query, variables }) =>
      /\bvisiblePosts\(first: \$first\)/.test(query) && variables.first === 1,
    );
    expect(reads).not.toHaveLength(0);
    expect(reads.every(({ authorization }) => authorization === 'Bearer app-user-token')).toBe(true);
  });

  it('reads the backend refusal of the new required column as that conflict, not as a missing input', async () => {
    stored.rules = PRIVATE;
    provisionErrors = [{ message: 'A required value is missing.', extensions: { code: 'NOT_NULL_VIOLATION', class: 'public' } }];

    const result = await run('add_policies', { table_name: 'posts', policies: TEAM });

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: 'Failed to add policies to "posts": table "posts" has rows, and the change adds the required column entity_id with no value for them.',
      calls: [suggests('create_field', { table_name: 'posts', field_name: 'entity_id', type: 'uuid', is_required: false })],
    });
  });

  it('says it reuses a column the table has, with that column\'s own facts, and counts a default computed for new rows as none for the rows there now', async () => {
    stored.rules = PRIVATE;
    stored.fields = [TITLE, { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: false, defaultValue: null }];

    const planned = await planOf('set_access', { table_name: 'posts', policies: TEAM_AUTHORS });

    expect(planned.columnsAdded).toEqual([{ name: 'owner_id', type: 'uuid', required: true, default: expect.stringMatching(/\S/), computed: true }]);
    expect(planned.columnsReused).toEqual([{ name: 'entity_id', type: 'uuid', required: false, default: null }]);
    expect(planned.failsIfRows).toEqual(['owner_id']);
  });

  it('blocks rules whose reused column has another type than their node needs, with the fixes', async () => {
    stored.rules = PRIVATE;
    stored.fields = [TITLE, { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'text' }, isRequired: false, defaultValue: null }];

    const ready = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: TEAM }, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: {
        code: 'conflict',
        message: expect.stringContaining('has the column entity_id as text, and the rules need it as uuid'),
        calls: [
          suggests('retype_field', { table_name: 'posts', field_name: 'entity_id', type: 'uuid' }),
          suggests('delete_field', { table_name: 'posts', field_name: 'entity_id' }),
        ],
      },
    });
    expect(provisions()).toEqual([]);
  });

  it('says what a reused column without its node\'s default means, from the finding of the after state', async () => {
    stored.fields = [TITLE, { id: 'f2', name: 'owner_id', tableId: 't1', type: { name: 'uuid' }, isRequired: false, defaultValue: null }];

    const planned = await planOf('set_access', { table_name: 'posts', policies: PRIVATE });

    const finding = planned.findingsAdded.find((entry) => entry.id === 'reused-column-differs');
    expect(finding?.details?.join(' ')).toMatch(/owner_id/);
  });

  it.each([
    ['a raw expression', { OR: [{ AuthzEntityMembership: TEAM_DATA }, { A_Const: { boolval: { boolval: true } } }] }],
    ['a mistyped node name', { OR: [{ NoSuchNode: {} }] }],
  ])('refuses %s in a rule a caller writes, before any plan', async (_case, data) => {
    const ready = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzComposite', privileges: ['select'], data }] }, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', context: { problems: [expect.objectContaining({ code: 'not-a-node' })] } } });
  });

  it('notes a rule part whose columns cannot be told, and does not refuse it', async () => {
    // The join's columns are read, and the columns the conditions read cannot be told.
    const data = { ref_table: 'users', ref_schema: 'app_public', join: [{ local_column: 'title', ref_column: 'name' }], conditions: [{ column: 'is_active', op: 'eq', value: true }] };
    const planned = await planOf('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzValueExists', privileges: ['select'], data }] });

    expect(planned.notes).toContainEqual(expect.stringContaining('cannot tell which columns AuthzValueExists reads'));
  });

  it('names the new column a misspelled rule adds', async () => {
    stored.fields = [TITLE, { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null }];

    const planned = await planOf('set_access', {
      table_name: 'posts',
      policies: [{ $type: 'AuthzEntityMembership', privileges: ['select'], data: { entity_field: 'entity_idd', membership_type: 2 } }],
    });

    expect(planned.columnsAdded).toEqual([{ ...ENTITY_ID, name: 'entity_idd' }]);
  });

  it.each([
    ['a rule', { $type: 'AuthzPeerOwnership', privileges: ['select'], data: { owner_field: 'peer_id', membership_type: 2 } }],
    ['a rule inside a combination', { $type: 'AuthzComposite', privileges: ['select'], data: { OR: [{ AuthzPeerOwnership: { owner_field: 'peer_id', membership_type: 2 } }] } }],
  ])('refuses %s that reads a column the table lacks and no node adds, before any change', async (_case, policy) => {
    const input = { table_name: 'posts', policies: [policy] };

    const ready = await constructiveGateDeps().precondition('set_access', input, cwd);
    const result = await run('set_access', input);

    expect(ready).toEqual({ kind: 'blocked', failure: result.failure });
    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: 'AuthzPeerOwnership reads the column "peer_id", which table "posts" does not have and this change does not add, so the backend cannot build the rule.',
      calls: [suggests('create_field', { table_name: 'posts', field_name: 'peer_id' }, ['type']), suggests('describe_schema', {})],
    });
    expectTextNamesNoTool(result.failure);
    expect(provisions()).toEqual([]);
  });

  it('a blueprint table: lists the columns its nodes add, and nothing about rows, since the table is new', async () => {
    const planned = await planOf('provision_blueprint', { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: TEAM }] } });

    expect(planned.columnsAdded).toContainEqual(ENTITY_ID);
    expect(planned.failsIfRows).toBeUndefined();
  });

  it('a blueprint table with "use_rls": false and rules: plans row security on, as the backend turns it on, with no finding that the rules do not apply', async () => {
    const input = {
      name: 'notes',
      description: 'Notes',
      definition: { tables: [{ table_name: 'notes', use_rls: false, nodes: ['DataDirectOwner'], fields: [{ name: 'title', type: 'text' }], policies: [{ $type: 'AuthzDirectOwner', data: { entity_field: 'owner_id' } }] }] },
    };

    const planned = await planOf('provision_blueprint', input);

    expect(planned.after.rowSecurity).toBe(true);
    expect(planned.notes).toContain('The table gives "use_rls": false, but the backend turns row security on for a table that has rules, so the rules apply.');
    expect(planned.findingsAdded.map((finding) => finding.id)).not.toContain('policies-without-row-security');
  });

  it('a blueprint table: refuses a rule that reads a column the table will not have', async () => {
    const input = {
      name: 'notes',
      description: 'Notes',
      definition: { tables: [{ table_name: 'notes', fields: [{ name: 'title', type: 'text' }], policies: [{ $type: 'AuthzPeerOwnership', data: { owner_field: 'peer_id', membership_type: 2 } }] }] },
    };

    const ready = await constructiveGateDeps().precondition('provision_blueprint', input, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: {
        code: 'invalid-input',
        message: 'Table "notes", rule 1 (AuthzPeerOwnership) reads the column "peer_id", which no field or node of notes adds, so the backend cannot build the rule.',
        hint: 'Add peer_id to the fields of notes, or name a column it has.',
      },
    });
  });

  it('says a change refused in a read-only transaction is read-only, with no call that writes', async () => {
    stored.rules = PRIVATE;
    provisionErrors = [
      {
        message: 'This request is read-only, so it cannot change anything. A read-only credential causes this.',
        extensions: { code: 'READ_ONLY_TRANSACTION', class: 'public', http: 403 },
      },
    ];

    const result = await run('set_access', { table_name: 'posts', policies: TEAM });

    expect(result.failure).toMatchObject({ code: 'read-only', retryable: false, message: expect.stringContaining('the request was read-only, so nothing changed') });
    expect(result.failure.calls).toBeUndefined();
  });

  it('says a refused rule in words, with the call that shows its parameters', async () => {
    provisionErrors = [
      { message: 'MEMBERSHIP_TYPE_SCOPE_NOT_FOUND', extensions: { code: 'MEMBERSHIP_TYPE_SCOPE_NOT_FOUND', class: 'public', context: { detail: 'membership_type 99 has no registered scope' } } },
    ];

    const result = await run('set_access', {
      table_name: 'posts',
      policies: [{ $type: 'AuthzEntityMembership', privileges: ['select'], data: { entity_field: 'entity_id', membership_type: 99 } }],
    });

    expect(result.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringContaining('membership_type names a kind of membership this database does not have'),
      calls: [suggests('describe_policy_type', { type: 'AuthzEntityMembership' })],
    });
  });
});

describe('delete_table of a table that another table needs', () => {
  const READERS = 'b0000000-0000-4000-8000-0000000000c3';
  const COMMENTS = 'b0000000-0000-4000-8000-0000000000c4';
  const readsPosts = { $type: 'AuthzValueExists', data: { ref_table_id: 't1', ref_schema: APP_PUBLIC_PHYSICAL, ref_table: 'posts', join: [{ local_column: 'post_id', ref_column: 'id' }] } };

  it('refuses before any change while an active rule of another table reads it or a column of another table links to it, with the step for each', async () => {
    otherTables = [
      { id: READERS, name: 'readers', category: 'APP', schemaId: 'schema-1' },
      { id: COMMENTS, name: 'comments', category: 'APP', schemaId: 'schema-1' },
    ];
    // A disabled rule of another table and a rule of the table itself do not keep it.
    const drafts = { ...policyRow(readsPosts, 'select'), tableId: 'b0000000-0000-4000-8000-0000000000c5', disabled: true };
    otherTables.push({ id: drafts.tableId, name: 'drafts', category: 'APP', schemaId: 'schema-1' });
    livePolicies = [...storedPolicies(stored.rules), { ...policyRow(readsPosts, 'select'), name: 'self' }, { ...policyRow(readsPosts, 'select'), tableId: READERS }, drafts];
    // The row of a key whose column a field delete dropped stays behind, and does not keep the table.
    foreignKeys = [{ tableId: COMMENTS, refTableId: 't1', fieldIds: ['f-post'], table: { name: 'comments' } }, { tableId: COMMENTS, refTableId: 't1', fieldIds: ['f-gone'], table: { name: 'comments' } }];
    stored.fields = [TITLE, { ...TITLE, id: 'f-post', name: 'post_id', tableId: COMMENTS }];

    const result = await run('delete_table', { table_name: 'posts' });

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message:
        'Table "posts" cannot be deleted while other tables need it, as the database refuses to drop a table that a rule or a link of another table depends on: ' +
        'the AuthzValueExists rule (select) of "readers" reads it and the column post_id of "comments" links to it.',
      calls: [suggests('explain_access', { table_name: 'readers' }), suggests('delete_field', { table_name: 'comments', field_name: 'post_id' })],
    });
    expectTextNamesNoTool(result.failure);
    expect(backend.requests.some(({ query }) => /^\s*mutation/.test(query))).toBe(false);
  });
});

describe('rules as the backend will store them', () => {
  const team = (data: Record<string, unknown>, privileges = ['select']) => ({ $type: 'AuthzEntityMembership', privileges, data: { entity_field: 'entity_id', ...data } });
  const sentRules = (index = 0) => (provisions()[index].variables.input as { secureTableProvision: { policies: Array<Record<string, unknown>> } }).secureTableProvision.policies;

  it('resolves entity_type before the plan, sends what will be stored, and the read-back agrees', async () => {
    const result = await run('set_access', { table_name: 'posts', policies: [team({ entity_type: 'org' }), team({ entity_field: 'owner_id', entity_type: 'channel' }, ['update'])] });

    expect(result.failure).toBeUndefined();
    expect(sentRules().map((rule) => rule.data)).toEqual([
      { entity_field: 'entity_id', membership_type: 2 },
      { entity_field: 'owner_id', membership_type: 3 },
      { entity_field: 'entity_id', membership_type: 2 },
    ]);
  });

  // The column a rule of an entity type reads references that type's own table, so the node that adds it names the type.
  const sentNodes = (index = 0) => (provisions()[index].variables.input as { secureTableProvision: { nodes: unknown[] } }).secureTableProvision.nodes;

  it('names the entity type of a rule in the Data node it sends, by name or by number, and none for an org rule', async () => {
    const byName = await run('set_access', { table_name: 'posts', policies: [team({ entity_field: 'channel_id', entity_type: 'channel' })] });
    const byNumber = await run('set_access', { table_name: 'posts', policies: [team({ entity_field: 'topic_id', membership_type: 3 })] });
    const org = await run('set_access', { table_name: 'posts', policies: [team({ entity_field: 'org_id', entity_type: 'org' })] });

    expect([byName.failure, byNumber.failure, org.failure]).toEqual([undefined, undefined, undefined]);
    expect(sentNodes(0)).toEqual([{ $type: 'DataEntityMembership', data: { entity_field_name: 'channel_id', entity_type: 'channel' } }]);
    expect(sentNodes(1)).toEqual([{ $type: 'DataEntityMembership', data: { entity_field_name: 'topic_id', entity_type: 'channel' } }]);
    expect(sentNodes(2)).toEqual([{ $type: 'DataEntityMembership', data: { entity_field_name: 'org_id' } }]);
  });

  it('names the entity type for a column the table has too, which keeps a foreign key it has', async () => {
    stored.fields = [TITLE, { id: 'f2', name: 'channel_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null }];

    const result = await run('set_access', { table_name: 'posts', policies: [team({ entity_field: 'channel_id', entity_type: 'channel' })] });

    expect(result.failure).toBeUndefined();
    expect(sentNodes()).toEqual([{ $type: 'DataEntityMembership', data: { entity_field_name: 'channel_id', entity_type: 'channel' } }]);
  });

  it('refuses an entity type the database does not have, with the ones it has', async () => {
    const ready = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [team({ entity_type: 'chanel' })] }, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringContaining('channel'), calls: [suggests('list_entity_types', {})] } });
  });

  it('refuses a role no API of the database has, and takes one an API runs as', async () => {
    const refused = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [{ ...team({ membership_type: 2 }), policy_role: 'nope' }] }, cwd);
    const taken = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [{ ...team({ membership_type: 2 }), policy_role: 'app_member' }] }, cwd);

    expect(refused).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', context: { problems: [expect.objectContaining({ code: 'unknown-role' })] } } });
    expect(taken).toMatchObject({ kind: 'ready' });
  });

  // A rule that reads another table names its schema, at the top and in a further table it joins.
  const valueRule = (schema: string) => {
    const join = [{ local_column: 'title', ref_column: 'title' }];
    return { $type: 'AuthzValueExists', privileges: ['select'], data: { ref_schema: schema, ref_table: 'comments', join, exists: { ref_schema: schema, ref_table: 'comments', join } } };
  };

  it('sends the schema a rule names as the physical name the backend checks the rule against', async () => {
    const result = await run('add_policies', { table_name: 'posts', policies: [valueRule('app_public')] });

    expect(result.failure).toBeUndefined();
    expect(sentRules()[0].data).toMatchObject({ ref_schema: APP_PUBLIC_PHYSICAL, exists: { ref_schema: APP_PUBLIC_PHYSICAL } });
  });

  it('provision_blueprint: sends the schema a rule names as its physical name too', async () => {
    const definition = { tables: [{ table_name: 'notes', fields: [{ name: 'title', type: 'text' }], policies: [valueRule('app_public')] }] };

    await run('provision_blueprint', { name: 'notes', description: 'Notes', definition });

    const created = backend.requests.find(({ query }) => /createBlueprint\b/.test(query));
    const sent = (created.variables.input as { blueprint: { definition: { tables: Array<{ policies: SentPolicy[] }> } } }).blueprint.definition;
    expect(sent.tables[0].policies[0].data).toMatchObject({ ref_schema: APP_PUBLIC_PHYSICAL, exists: { ref_schema: APP_PUBLIC_PHYSICAL } });
  });

  it('refuses a schema the database does not have, with the ones it has', async () => {
    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [valueRule('public')] }, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: { code: 'invalid-input', message: expect.stringContaining('ref_schema is "public", which is not a schema of this database.'), hint: expect.stringContaining('"app_public"'), context: { problems: [expect.objectContaining({ rule: 1, path: 'ref_schema' }), expect.objectContaining({ rule: 1, path: 'exists.ref_schema' })] } },
    });
  });

  describe('a rule that names the table it reads by its name alone', () => {
    const REVIEWERS = 'b0000000-0000-4000-8000-0000000000b2';
    const join = [{ local_column: 'title', ref_column: 'title' }];
    const readsByName = (name: string, nested = name) => ({ $type: 'AuthzValueExists', privileges: ['select'], data: { ref_table: name, join, exists: { ref_table: nested, join } } });
    beforeEach(() => {
      otherTables = [{ id: REVIEWERS, name: 'reviewers', category: 'APP', schemaId: 'schema-1' }];
    });

    it('add_policies: sends the id of the one table of that name, at the top and in a further table', async () => {
      const result = await run('add_policies', { table_name: 'posts', policies: [readsByName('reviewers')] });

      expect(result.failure).toBeUndefined();
      expect(sentRules()[0].data).toMatchObject({ ref_table: 'reviewers', ref_table_id: REVIEWERS, exists: { ref_table: 'reviewers', ref_table_id: REVIEWERS } });
      expect(sentRules()[0].data).not.toHaveProperty('ref_schema');
    });

    it('add_policies: refuses a name no table has, with the tables there are and their schemas', async () => {
      const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [readsByName('reviewer', 'reviewers')] }, cwd);

      expect(ready).toMatchObject({
        kind: 'blocked',
        failure: {
          code: 'invalid-input',
          message: 'Rule 1 (AuthzValueExists): ref_table is "reviewer", and no table has that name; did you mean "reviewers", in app_public?',
          hint: 'Name a table there is: "posts" and "reviewers" in app_public.',
          calls: [suggests('describe_schema', {})],
          context: { problems: [{ rule: 1, path: 'ref_table', code: 'unknown-table', message: expect.any(String) }] },
        },
      });
    });

    it('add_policies: refuses a name two tables have, with the schema of each', async () => {
      otherTables.push({ id: 'u2', name: 'reviewers', category: 'APP', schemaId: 'schema-users' });

      const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [readsByName('reviewers', 'posts')] }, cwd);

      expect(ready).toMatchObject({
        kind: 'blocked',
        failure: {
          code: 'invalid-input',
          message: 'Rule 1 (AuthzValueExists): ref_table is "reviewers", and 2 tables have that name: one in app_public and one in users_public. Add "ref_schema" with the schema of the one the rule reads.',
          context: { problems: [{ rule: 1, path: 'ref_table', code: 'ambiguous-table', message: expect.any(String) }] },
        },
      });
    });

    const blueprintSent = () => {
      const created = backend.requests.find(({ query }) => /createBlueprint\b/.test(query));
      return (created.variables.input as { blueprint: { definition: { tables: Array<{ table_name: string; policies: SentPolicy[] }> } } }).blueprint.definition;
    };

    const notesReading = (name: string) => ({
      tables: [
        { table_name: 'notes', fields: [{ name: 'title', type: 'text' }], policies: [readsByName('note_shares', name)] },
        { table_name: 'note_shares', fields: [{ name: 'title', type: 'text' }], policies: [] },
      ],
    });

    it('provision_blueprint: sends a table of the blueprint, and one table of the database has, by its name, which the backend resolves after the relations', async () => {
      const result = await run('provision_blueprint', { name: 'notes', description: 'Notes', definition: notesReading('reviewers') });

      expect(result.failure).toBeUndefined();
      expect(blueprintSent().tables[0].policies[0].data).toEqual({ ref_table: 'note_shares', join, exists: { ref_table: 'reviewers', join } });
    });

    it('provision_blueprint: sends the id of an app table whose name a table of a module has too, which the backend cannot resolve by the name', async () => {
      otherTables.push({ id: 'b-reviewers', name: 'reviewers', category: 'MODULE', schemaId: 'schema-billing' });

      const result = await run('provision_blueprint', { name: 'notes', description: 'Notes', definition: notesReading('reviewers') });

      expect(result.failure).toBeUndefined();
      expect(blueprintSent().tables[0].policies[0].data).toEqual({ ref_table: 'note_shares', join, exists: { ref_table: 'reviewers', ref_table_id: REVIEWERS, join } });
    });

    it('provision_blueprint: refuses two new tables whose rules read each other by name', async () => {
      const definition = {
        tables: [
          { table_name: 'notes', nodes: ['DataDirectOwner'], fields: [{ name: 'title', type: 'text' }], policies: [{ $type: 'AuthzValueExists', privileges: ['select'], data: { ref_table: 'note_shares', join } }] },
          { table_name: 'note_shares', nodes: ['DataDirectOwner'], fields: [{ name: 'title', type: 'text' }], policies: [{ $type: 'AuthzValueExists', privileges: ['select'], data: { ref_table: 'notes', join } }] },
        ],
      };

      const ready = await constructiveGateDeps().precondition('provision_blueprint', { name: 'notes', description: 'Notes', definition }, cwd);

      expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringContaining('The rules of notes read note_shares, and the rules of note_shares read notes') } });
    });
  });

  it.each([
    ['the same rule twice', [team({ membership_type: 2 }), team({ membership_type: 2 })], ['select']],
    ['one rule in two pieces that overlap', [team({ membership_type: 2 }, ['select', 'update']), team({ membership_type: 2 }, ['update', 'delete'])], ['select', 'update', 'delete']],
  ])('sends %s as one rule with all its privileges', async (_case, policies, privileges) => {
    await run('set_access', { table_name: 'posts', policies });

    expect(sentRules()).toEqual([
      expect.objectContaining({ $type: 'AuthzEntityMembership', privileges }),
      expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false, privileges: ['insert', 'update', 'delete'] }),
    ]);
  });

  it('add_policies: refuses a rule the table has', async () => {
    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: TEAM }, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'conflict', message: expect.stringContaining('so the backend would skip this one') } });
  });

  // The backend names a policy by its type, role and privilege, so it refuses a second one of all three.
  it.each<[string, string, Record<string, unknown>, SentPolicy[]]>([
    ['set_access, two rules in the list', 'set_access', { table_name: 'posts', policies: [team({ membership_type: 2 }), team({ entity_field: 'owner_id', membership_type: 2 })] }, TEAM],
    ['add_policies, beside a rule the table has', 'add_policies', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner', privileges: ['select'], data: { entity_field: 'author_id' } }] }, OWN_READS],
    [
      'provision_blueprint, two rules of a table',
      'provision_blueprint',
      { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: [team({ membership_type: 2 }), { ...team({ entity_field: 'owner_id', membership_type: 2 }), permissive: false }] }] } },
      TEAM,
    ],
  ])('refuses a second rule of one type, role and privilege before the plan: %s, and points to AuthzComposite', async (_case, toolName, input, rules) => {
    stored.rules = rules;

    const ready = await constructiveGateDeps().precondition(toolName, input, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: { message: expect.stringMatching(/second Authz\w+ rule for select and the role authenticated/), calls: expect.arrayContaining([suggests('describe_policy_type', { type: 'AuthzComposite' })]) },
    });
    expect(ready.kind === 'blocked' && ready.failure.hint).toMatch(/AuthzComposite/);
    expectTextNamesNoTool(ready.kind === 'blocked' ? ready.failure : undefined);
    expect(provisions()).toEqual([]);
  });

  // The backend keeps one rule of a type with the same data on a table, whatever its role, and the two roles' rows share a name.
  it.each<[string, Record<string, unknown>]>([
    ['set_access', { table_name: 'posts', policies: [{ $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'authenticated' }, { $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'authenticated_client' }] }],
    [
      'provision_blueprint',
      {
        name: 'twins',
        description: 'Two roles',
        definition: { tables: [{ table_name: 'twins', policies: [{ $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'authenticated' }, { $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'authenticated_client' }] }] },
      },
    ],
  ])('%s: refuses a second rule of one type and data for another role before the plan', async (toolName, input) => {
    const ready = await constructiveGateDeps().precondition(toolName, input, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringContaining('has the same policy type and data as rule 1') } });
    // The tools do not read which roles are members of which, so the hint names no role to use instead.
    expect(ready.kind === 'blocked' && ready.failure.hint).not.toMatch(/"(public|authenticated|anonymous)"/);
    expect(provisions()).toEqual([]);
  });

  const READ_ALL = { $type: 'AuthzAllowAll', privileges: ['select'] };
  const SIGNED_IN_IN_COMPOSITE = '{"$type":"AuthzComposite","policy_role":"authenticated","privileges":["select"],"data":{"AuthzAllowAll":{}}}';

  it('refuses a rule for anonymous beside the same one for the signed-in, and gives the signed-in one inside an AuthzComposite as the way', async () => {
    const ready = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [{ ...READ_ALL, policy_role: 'anonymous' }, { ...READ_ALL, policy_role: 'authenticated' }] }, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: {
        code: 'invalid-input',
        message: expect.stringContaining('has the same policy type and data as rule 1'),
        hint:
          'A rule lets in only its role and the roles that are members of it, and the signed-in are not members of "anonymous", so one rule cannot let in both. ' +
          `Keep the rule for "anonymous", and give "authenticated" the same check inside an AuthzComposite rule: ${SIGNED_IN_IN_COMPOSITE}.`,
      },
    });
    expect(provisions()).toEqual([]);
  });

  it('add_policies: refuses a rule for anonymous beside the same one the table has for the signed-in, with the set that keeps both as the way', async () => {
    stored.rules = [READ_ALL];

    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [{ ...READ_ALL, policy_role: 'anonymous' }] }, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: {
        code: 'conflict',
        message: expect.stringContaining('so the backend would skip this one'),
        hint:
          'A rule lets in only its role and the roles that are members of it, and the signed-in are not members of "anonymous", so one rule cannot let in both. ' +
          `Replace the table's rules with a set that keeps this rule for "anonymous" and gives "authenticated" the same check inside an AuthzComposite rule: ${SIGNED_IN_IN_COMPOSITE}.`,
      },
    });
  });

  const RESTRICTIVE_IN_COMPOSITE = '{"$type":"AuthzComposite","policy_role":"authenticated","privileges":["select"],"permissive":false,"data":{"AuthzAllowAll":{}}}';

  it('keeps a restrictive rule restrictive in the AuthzComposite the hint gives for the signed-in', async () => {
    const restrictive = { ...READ_ALL, permissive: false };
    const ready = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [{ ...restrictive, policy_role: 'anonymous' }, { ...restrictive, policy_role: 'authenticated' }] }, cwd);

    expect(ready.kind === 'blocked' && ready.failure.hint).toContain(`inside an AuthzComposite rule: ${RESTRICTIVE_IN_COMPOSITE}.`);
  });

  it('add_policies: keeps the restrictive rule the table has restrictive in the AuthzComposite the hint gives', async () => {
    stored.rules = [{ ...READ_ALL, permissive: false }];

    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [{ ...READ_ALL, policy_role: 'anonymous' }] }, cwd);

    expect(ready.kind === 'blocked' && ready.failure.hint).toContain(`inside an AuthzComposite rule: ${RESTRICTIVE_IN_COMPOSITE}.`);
  });

  describe('rules of two tables that read each other', () => {
    const REVIEWERS = 'b0000000-0000-4000-8000-0000000000b2';
    // The table reviewers, whose select rule reads posts.
    const reviewersReadPosts = (postsSelect: SentPolicy[]) => {
      stored.fields = [{ ...TITLE, id: 'f0', name: 'id', type: { name: 'uuid' } }, TITLE];
      otherTables = [{ id: REVIEWERS, name: 'reviewers', category: 'APP', schemaId: 'schema-1' }];
      livePolicies = [
        ...storedPolicies(postsSelect),
        { ...policyRow({ $type: 'AuthzValueExists', data: { ref_table_id: 't1', join: [{ local_column: 'post_id', ref_column: 'id' }] } }, 'select'), tableId: REVIEWERS },
      ];
    };
    const readsReviewers = { $type: 'AuthzValueExists', privileges: ['insert'], data: { ref_table_id: REVIEWERS, join: [{ local_column: 'id', ref_column: 'post_id' }] } };

    it('add_policies: refuses a rule that reads a table whose select rule reads this one back when its select rules hold a subquery, and takes it when they hold none', async () => {
      reviewersReadPosts([{ $type: 'AuthzAllowAll', privileges: ['select'] }]);
      const taken = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [readsReviewers] }, cwd);
      reviewersReadPosts(OWN_READS);
      const refused = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [readsReviewers] }, cwd);

      expect(taken.kind === 'blocked' ? taken.failure.message : taken.kind).toBe('ready');
      expect(refused).toMatchObject({
        kind: 'blocked',
        failure: {
          code: 'invalid-input',
          message:
            'The rules of posts read reviewers, and the rules of reviewers read posts, so for "authenticated" the database refuses insert on posts with "infinite recursion detected in policy": ' +
            'it checks the rules of each table a rule reads, and that leads back to a table whose rules it is checking.',
          hint:
            'Let the rules of one of the tables read only its own columns: for example, copy the column the other rule checks (such as the owner) into that table, and check it there. ' +
            'When that table links to the other, the node DataInheritFromParent copies the column on each write: "parent_fk_field" is the column that links, and "fields" lists the columns to copy. ' +
            'In a blueprint, the backend builds the node before the relations, so list the column that links in the table\'s "fields" too, not only in the relation, ' +
            'and give the node "parent_table", the table it links to.',
          calls: [suggests('describe_node_type', { type: 'DataInheritFromParent' })],
        },
      });
      expect(provisions()).toEqual([]);
    });

    it('add_policies: takes a loop through a rule type the database has not shown to read a table in a subquery', async () => {
      reviewersReadPosts(OWN_READS);
      const matchesReviewers = { $type: 'AuthzValueMatch', privileges: ['insert'], data: { ref_table_id: REVIEWERS, join: [{ local_column: 'id', ref_column: 'post_id' }], match: { ref_column: 'post_id', operator: 'in', allowed: ['x'] } } };

      const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [matchesReviewers] }, cwd);

      expect(ready.kind === 'blocked' ? ready.failure.message : ready.kind).toBe('ready');
    });
  });

  it('add_policies: refuses a rule the backend would skip, one of a type the table has with the same data', async () => {
    stored.rules = OWN_READS;

    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [{ $type: 'AuthzDirectOwner', privileges: ['update'], data: { entity_field: 'owner_id' } }] }, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'conflict', message: expect.stringContaining('so the backend would skip this one') } });
  });

  it('add_policies: refuses a team rule beside writes on a table that has the backend\'s read-only limit, whose name the backend never changes', async () => {
    stored.rules = TEAM_AUTHORS;

    const ready = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [team({ entity_field: 'owner_id', membership_type: 2 }, ['update'])] }, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'conflict', message: expect.stringContaining('already has the policy auth_ins_read_only_restriction'), calls: [suggests('explain_access', { table_name: 'posts' })] } });
  });

  it('sends one rule for two that differ only in their privileges, as the backend keeps one rule of a type with the same data', async () => {
    await run('set_access', { table_name: 'posts', policies: [team({ membership_type: 2 }, ['select']), team({ membership_type: 2 }, ['update'])] });

    expect(sentRules()).toEqual([
      expect.objectContaining({ $type: 'AuthzEntityMembership', privileges: ['select', 'update'] }),
      expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false, privileges: ['insert', 'update', 'delete'] }),
    ]);
  });
});

describe('an empty rule list', () => {
  it('is refused, and says how to let no one in', async () => {
    const replaced = await constructiveGateDeps().precondition('set_access', { table_name: 'posts', policies: [] }, cwd);
    const added = await constructiveGateDeps().precondition('add_policies', { table_name: 'posts', policies: [] }, cwd);

    expect(replaced).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringContaining('AuthzDenyAll') } });
    expect(added).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', message: expect.stringContaining('give at least one rule to add') } });
  });
});

describe('set_access reads the access back and compares it with the plan', () => {
  const input = { table_name: 'posts', policies: TEAM };
  // The column the team rule adds, there once the change has run.
  const ENTITY: Field = { id: 'f2', name: 'entity_id', tableId: 't1', type: { name: 'uuid' }, isRequired: true, defaultValue: null };
  const holds = (rows: unknown[]) => () => {
    stored.fields = [TITLE, ENTITY];
    livePolicies = rows;
  };
  beforeEach(() => {
    stored.rules = PRIVATE;
  });

  it('is a success when the table holds the planned set, whatever the backend adds that means nothing', async () => {
    // Extra readback data and a different rule order.
    afterProvision = holds(
      storedPolicies(TEAM)
        .map((row) => (row.policyType === 'AuthzEntityMembership' ? { ...row, data: { ...row.data, sprt_table: 'workspace_members' } } : row))
        .reverse(),
    );

    const result = await run('set_access', input);

    expect(result.failure).toBeUndefined();
  });

  it('is a conflict that names the unplanned rules when the table holds the union of two rule sets, and suggests the calls that help', async () => {
    afterProvision = holds([...storedPolicies(TEAM), ...storedPolicies(PRIVATE)]);

    const result = await run('set_access', input);

    expect(result.failure).toMatchObject({
      code: 'conflict',
      message: expect.stringMatching(/^The access of table "posts" is not what the approved plan said: .*AuthzAppMemberOwner.*Another change may have run at the same moment\.$/),
      calls: [suggests('explain_access', { table_name: 'posts' }), suggests('set_access', input)],
      context: { difference: { unplanned: [expect.objectContaining({ type: 'AuthzAppMemberOwner' })], missing: [] } },
    });
    expectTextNamesNoTool(result.failure);
  });

  it('is a conflict when a planned rule is missing', async () => {
    afterProvision = holds(storedPolicies(TEAM).filter((row) => row.policyType !== 'AuthzNotReadOnly'));

    const result = await run('set_access', input);

    expect(result.failure).toMatchObject({
      code: 'conflict',
      context: { difference: { missing: [expect.objectContaining({ type: 'AuthzNotReadOnly' })], unplanned: [] } },
    });
  });

  it('says the comparison is exact for a rule with a part no Authz node describes', async () => {
    const raw = { tableId: 't1', policyType: 'AuthzComposite', privilege: 'SELECT', permissive: true, granteeName: 'authenticated', disabled: false, data: { OR: [{ A_Const: { boolval: { boolval: true } } }] } };
    afterProvision = holds([...storedPolicies(TEAM), raw]);

    const result = await run('set_access', input);

    expect(result.failure).toMatchObject({ code: 'conflict', message: expect.stringContaining('the comparison of AuthzComposite is exact, not by meaning') });
  });

  it.each<[string, GraphQLAnswer]>([
    ['no answer', { data: null, errors: [{ message: 'connect ECONNREFUSED', extensions: { code: 'NETWORK' } }] }],
    ['a failing backend', { status: 503, errors: [{ message: 'Service Unavailable' }] }],
  ])('reads once more after a short wait when the read-back fails in a way that can pass (%s), and then reports what it read', async (_kind, failure) => {
    policyFailure = failure;
    afterProvision = () => {
      holds(storedPolicies(TEAM))();
      policyFailures = 1;
    };

    const result = await run('set_access', input);

    expect(result.failure).toBeUndefined();
  });

  it('gives the sign-in when the session ended during the read-back, and stays unverified', async () => {
    afterProvision = () => {
      policiesSignedOut = true;
    };

    const result = await run('set_access', input);

    expect(result.failure).toMatchObject({ code: 'unverified', hint: expect.stringMatching(/sign in/i) });
  });

  it('says the change was sent and could not be verified when the read-back fails', async () => {
    afterProvision = () => {
      policiesFail = true;
    };

    const result = await run('set_access', input);

    expect(result.failure).toMatchObject({
      code: 'unverified',
      message: expect.stringContaining('The change to the access of table "posts" was sent, and the backend answered that it applied it, but reading the access back failed'),
      calls: [suggests('explain_access', { table_name: 'posts' })],
    });
  });

  it('add_policies: plans what the backend adds itself, the grants a rule list sends and the read-only limit beside a team rule', async () => {
    grantRows = GRANT_ROWS.filter((row) => row.privilege === 'SELECT');
    const policies = [{ $type: 'AuthzEntityMembership', privileges: ['select', 'update'], data: TEAM_DATA }];

    const planned = await planOf('add_policies', { table_name: 'posts', policies });
    const result = await run('add_policies', { table_name: 'posts', policies });

    expect(result.failure).toBeUndefined();
    expect(planned.after.rules).toContainEqual(expect.objectContaining({ $type: 'AuthzNotReadOnly', permissive: false }));
    expect(planned.after.grants).toEqual(['select, insert, update and delete to authenticated']);
    expect(planned.notes).toContain('The backend adds its own read-only limit beside the team rule, for the writes this change grants.');
  });

  it('add_policies: a rule that was there and is gone after the change is a conflict too', async () => {
    afterProvision = holds(storedPolicies(TEAM));

    const result = await run('add_policies', { table_name: 'posts', policies: TEAM });

    expect(result.failure).toMatchObject({ code: 'conflict', context: { difference: { missing: [expect.objectContaining({ type: 'AuthzAppMemberOwner' })] } } });
    expect(result.failure.calls).toEqual([suggests('explain_access', { table_name: 'posts' })]);
  });
});

describe('plans that show access', () => {
  it('add_policies: plans the rules now and after, then adds their nodes, rules and grants without replacing', async () => {
    stored.rules = PRIVATE;
    const input = { table_name: 'posts', policies: TEAM };

    const planned = await planOf('add_policies', input);
    const result = await run('add_policies', input);

    expect(planned.before.rules.map((rule) => rule.words)).toEqual(wordsOf(PRIVATE));
    expect(planned.after.rules.map((rule) => rule.$type)).toEqual(['AuthzAppMemberOwner', 'AuthzEntityMembership', 'AuthzNotReadOnly']);
    expect(result.failure).toBeUndefined();
    const sent = (provisions()[0].variables.input as { secureTableProvision: Record<string, unknown> }).secureTableProvision;
    expect(sent).toMatchObject({ tableId: 't1', nodes: [{ $type: 'DataEntityMembership', data: { entity_field_name: 'entity_id' } }], policies: TEAM, grants: GRANTS });
    expect(sent.owns).toBeUndefined();
  });

  it('provision_blueprint: plans each new table\'s rules in words, with the backend\'s read-only limit and the findings', async () => {
    const input = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: TEAM }] } };

    const ready = await constructiveGateDeps().precondition('provision_blueprint', input, cwd);

    const { access } = ready as unknown as Planned & { access: Array<{ table: string }> };
    expect(access).toHaveLength(1);
    expect(access[0]).toMatchObject({ table: 'notes', findingsRemoved: [] });
    expect(access[0].before).toBeUndefined();
    expect(access[0].after.rules.map((rule) => rule.words)).toEqual(wordsOf(TEAM));
  });
});

describe('the findings a change adds, in its result', () => {
  it('add_policies: gives them as the plan gave them, for a run approved without the plan shown', async () => {
    stored.rules = OWN_READS;
    const input = { table_name: 'posts', policies: PRIVATE };

    const planned = await planOf('add_policies', input);
    const result = await run('add_policies', input);

    expect(result.failure).toBeUndefined();
    expect(planned.findingsAdded.map((finding) => finding.id)).toContain('new-app-members-refused');
    expect(result.details.findings).toEqual(planned.findingsAdded.map((finding) => ({ table: 'posts', ...finding })));
  });

  it('provision_blueprint: gives them for each new table, as the plan gave them', async () => {
    const input = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: PRIVATE }] } };

    const { access } = (await constructiveGateDeps().precondition('provision_blueprint', input, cwd)) as unknown as Planned;
    const result = await run('provision_blueprint', input);

    expect(result.failure).toBeUndefined();
    expect(access[0].findingsAdded.map((finding) => finding.id)).toContain('new-app-members-refused');
    expect(result.details.findings).toEqual(access[0].findingsAdded.map((finding) => ({ table: 'notes', ...finding })));
  });
});

describe('a rule for people who are not signed in', () => {
  const READ_ANON = { $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'anonymous' };
  const ANON_READS = { roles: ['anonymous'], privileges: [['select', '*']] };
  const grantsSent = () => (provisions()[0].variables.input as { secureTableProvision: { grants?: unknown[] } }).secureTableProvision.grants;

  it('add_policies grants anonymous the privileges of the rule, and no more', async () => {
    const result = await run('add_policies', { table_name: 'posts', policies: [READ_ANON] });

    expect(result.failure).toBeUndefined();
    expect(grantsSent()).toEqual([expect.objectContaining({ roles: ['authenticated'] }), ANON_READS]);
  });

  it('set_access grants anonymous the privileges of the rule, and keeps the other grants', async () => {
    const result = await run('set_access', { table_name: 'posts', policies: [READ_ANON, ...PRIVATE] });

    expect(result.failure).toBeUndefined();
    expect(grantsSent()).toEqual([ANON_READS]);
  });

  it('provision_blueprint grants anonymous the privileges of the rule beside the grants to the signed-in', async () => {
    const result = await run('provision_blueprint', { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: [READ_ANON, ...PRIVATE] }] } });

    expect(result.failure).toBeUndefined();
    const created = backend.requests.find(({ query }) => /createBlueprint\b/.test(query));
    expect((created.variables.input as { blueprint: { definition: { tables: Array<{ grants: unknown[] }> } } }).blueprint.definition.tables[0].grants).toEqual([
      expect.objectContaining({ roles: ['authenticated'] }),
      ANON_READS,
    ]);
  });

  it('says in the words of the rule that people who are not signed in get its privileges', async () => {
    const planned = await planOf('add_policies', { table_name: 'posts', policies: [READ_ANON] });

    expect(planned.after.rules.find((rule) => rule.$type === 'AuthzAllowAll').words).toMatch(/ People who are not signed in get select on the rows this rule lets in\.$/);
  });

  it('says the same of a rule for public, whose grant reaches people who are not signed in too', async () => {
    const planned = await planOf('add_policies', { table_name: 'posts', policies: [{ ...READ_ANON, policy_role: 'public' }] });

    expect(planned.after.rules.find((rule) => rule.$type === 'AuthzAllowAll').words).toMatch(/ People who are not signed in get select on the rows this rule lets in\.$/);
  });
});

describe('what provision_blueprint says it made', () => {
  it('counts and names the junction table of a many-to-many relation, in a blueprint of no other table', async () => {
    otherTables = [{ id: 't2', name: 'tags', category: 'APP', schemaId: 'schema-1' }];
    const relation = { $type: 'RelationManyToMany', source_table: 'posts', target_table: 'tags', junction_table_name: 'post_tags', delete_action: 'c' };

    const result = await run('provision_blueprint', { name: 'links', description: 'Links', definition: { tables: [], relations: [relation] } });

    expect(result.failure).toBeUndefined();
    expect(result.details.created).toBe(1);
    expect((result.content[0] as { text: string }).text).toBe('Created 1 table from "links":\n  - post_tags (the junction table of posts and tags)');
  });
});

describe('set_access grants what its rules need', () => {
  it('grants each role a rule names each operation its rules let it do that the table does not grant it yet', async () => {
    grantRows = GRANT_ROWS.filter(({ privilege }) => privilege === 'SELECT');
    const rules = [
      { $type: 'AuthzDirectOwner', privileges: ['select', 'insert'], data: { entity_field: 'owner_id' } },
      { $type: 'AuthzAllowAll', privileges: ['select'], policy_role: 'anonymous' },
    ];

    const result = await run('set_access', { table_name: 'posts', policies: rules });

    expect(result.failure).toBeUndefined();
    expect((provisions()[0].variables.input as { secureTableProvision: Sent }).secureTableProvision.grants).toEqual([
      { roles: ['authenticated'], privileges: [['insert', '*']] },
      { roles: ['anonymous'], privileges: [['select', '*']] },
    ]);
  });
});

describe('add_policies follows the registry for a rule list', () => {
  it('adds the Data node of AuthzMemberOwner', async () => {
    const result = await run('add_policies', { table_name: 'posts', policies: [{ $type: 'AuthzMemberOwner', privileges: ['update'], data: { membership_type: 2 } }] });

    expect(result.failure).toBeUndefined();
    const sent = (provisions()[0].variables.input as { secureTableProvision: { nodes: { $type: string }[] } }).secureTableProvision;
    expect(sent.nodes.map((node) => node.$type)).toEqual(['DataOwnershipInEntity']);
  });
});

describe('rule data is checked against the registry before any change', () => {
  it('add_policies: a key the node does not have is refused with the nearest key and the call for the node\'s parameters', async () => {
    const input = { table_name: 'posts', policies: [{ $type: 'AuthzEntityMembership', privileges: ['select'], data: { entity_field: 'entity_id', membership_type: 2, is_admn: true } }] };

    const ready = await constructiveGateDeps().precondition('add_policies', input, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: { code: 'invalid-input', message: expect.stringContaining('did you mean "is_admin"'), calls: [suggests('describe_policy_type', { type: 'AuthzEntityMembership' })] },
    });
    expect(provisions()).toEqual([]);
  });

  it('set_access: a wrong type, and a value outside an enum, say what is allowed', async () => {
    const wrongType = await run('set_access', {
      table_name: 'posts',
      policies: [{ $type: 'AuthzEntityMembership', privileges: ['select'], data: { entity_field: 'entity_id', membership_type: true } }],
    });
    const outsideEnum = await run('set_access', {
      table_name: 'posts',
      policies: [{ $type: 'AuthzOrgHierarchy', privileges: ['select'], data: { direction: 'sideways', anchor_field: 'owner_id' } }],
    });

    expect(wrongType.failure).toMatchObject({
      code: 'invalid-input',
      message: expect.stringMatching(/^Rule 1 \(AuthzEntityMembership\): AuthzEntityMembership's "membership_type" must be /),
      calls: [suggests('describe_policy_type', { type: 'AuthzEntityMembership' })],
    });
    expectTextNamesNoTool(wrongType.failure);
    expect(outsideEnum.failure).toMatchObject({ code: 'invalid-input', message: 'Rule 1 (AuthzOrgHierarchy): AuthzOrgHierarchy\'s "direction" must be one of "up", "down".' });
    expect(provisions()).toEqual([]);
  });

  it('set_access: refuses data the backend refuses by its own rules, with a call for each node a problem is in', async () => {
    const empty = await run('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzComposite', privileges: ['select'], data: { AND: [] } }] });
    const nested = await run('set_access', {
      table_name: 'posts',
      policies: [{ $type: 'AuthzComposite', privileges: ['select'], data: { OR: [{ AuthzEntityMembership: { entity_field: 'entity_id', membership_type: '2' } }] } }],
    });

    expect(empty.failure).toMatchObject({ code: 'invalid-input', calls: [suggests('describe_policy_type', { type: 'AuthzComposite' })] });
    expect(nested.failure).toMatchObject({
      code: 'invalid-input',
      calls: [suggests('describe_policy_type', { type: 'AuthzComposite' }), suggests('describe_policy_type', { type: 'AuthzEntityMembership' })],
    });
    expectTextNamesNoTool(nested.failure);
    expect(provisions()).toEqual([]);
  });

  it.each([
    ['a mistyped node', { OR: [{ AuthzEntityMembershp: TEAM_DATA }] }, 'did you mean "AuthzEntityMembership"', [suggests('describe_policy_type', { type: 'AuthzEntityMembership' })]],
    ['a raw expression', { OR: [{ A_Const: { boolval: { boolval: true } } }] }, 'it is a raw expression or a node the registry does not have', [suggests('describe_policy_type', {})]],
  ])('set_access: %s is refused with the call that helps', async (_case, data, message, calls) => {
    const result = await run('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzComposite', privileges: ['select'], data }] });

    expect(result.failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining(message), calls });
    expectTextNamesNoTool(result.failure);
    expect(provisions()).toEqual([]);
  });

  it('provision_blueprint: a missing required key blocks the blueprint before anything changes', async () => {
    const input = { name: 'notes', description: 'Notes', definition: { tables: [{ table_name: 'notes', policies: [{ $type: 'AuthzNotReadOnly', permissive: false }] }] } };

    const ready = await constructiveGateDeps().precondition('provision_blueprint', input, cwd);

    expect(ready).toMatchObject({
      kind: 'blocked',
      failure: { code: 'invalid-input', message: expect.stringContaining('Table "notes", rule 1 (AuthzNotReadOnly): AuthzNotReadOnly needs "entity_field"') },
    });
  });

  it('set_access: a key the backend writes itself is refused in a rule a caller writes', async () => {
    const input = {
      table_name: 'posts',
      policies: [{ $type: 'AuthzEntityMembership', privileges: ['select'], data: { ...TEAM_DATA, mask_table: 'posts' } }],
    };

    const ready = await constructiveGateDeps().precondition('set_access', input, cwd);

    expect(ready).toMatchObject({ kind: 'blocked', failure: { code: 'invalid-input', context: { problems: [expect.objectContaining({ code: 'stored-only-key' })] } } });
  });
});

describe('a key a rule object does not have is refused, not dropped', () => {
  const blocked = async (toolName: string, input: Record<string, unknown>) => {
    const ready = await constructiveGateDeps().precondition(toolName, input, cwd);
    expect(ready.kind).toBe('blocked');
    return ready.kind === 'blocked' ? ready.failure : undefined;
  };
  const team = { $type: 'AuthzEntityMembership', privileges: ['select'], data: TEAM_DATA };

  it.each([
    ['permisive', { permisive: false }, '"permisive" is not a key of a rule: use "permissive".'],
    ['role', { role: 'anonymous' }, '"role" is not a key of a rule: the role is "policy_role".'],
    ['restrictive', { restrictive: true }, '"restrictive" is not a key of a rule: a restrictive rule has "permissive": false.'],
    ['with_check', { with_check: { $type: 'AuthzAllowAll' } }, '"with_check" is not supported in a rule you write: the tools cannot give an update rule its own check of the changed row.'],
  ])('set_access: %s', async (_key, extra, message) => {
    const failure = await blocked('set_access', { table_name: 'posts', policies: [{ ...team, ...extra }] });

    expect(failure).toMatchObject({ code: 'invalid-input', message: expect.stringContaining(message) });
    expect(provisions()).toEqual([]);
  });

  it('add_policies takes the same rule shape, and names a key of another one', async () => {
    const failure = await blocked('add_policies', { table_name: 'posts', policies: [{ $type: 'AuthzAllowAll', operations: ['read'] }] });

    expect(failure.message).toContain('"operations" is not a key of a rule: give "privileges" (select, insert, update, delete).');
  });

  it('provision_blueprint: a key a rule does not have, by the same rule shape', async () => {
    const failure = await blocked('provision_blueprint', {
      name: 'notes',
      description: 'Notes',
      definition: { tables: [{ table_name: 'notes', policies: [{ $type: 'AuthzAllowAll', permisive: false }] }] },
    });

    expect(failure.message).toContain('Table "notes", rule 1 (AuthzAllowAll): "permisive" is not a key of a rule: use "permissive".');
  });

  it.each(constructiveDbTools.map((candidate) => candidate.name))('%s: a top-level key it does not have', async (name) => {
    const parsed = tool(name).parameters.safeParse({ tabel_name: 'posts' });

    expect(parsed.success).toBe(false);
    expect(parsed.error.issues.map((issue) => issue.message).join(' ')).toContain('"tabel_name" is not a key of the input');
  });

  it('a top-level key names the nearest known one', async () => {
    const failure = await blocked('provision_database', { database_nme: 'next' });

    expect(failure.message).toContain('"database_nme" is not a key of the input: use "database_name".');
  });

  it('update_template: a patch key', async () => {
    const failure = await blocked('update_template', { templateName: 'Todo', patch: { visiblity: 'public' } });

    expect(failure.message).toContain('"visiblity" is not a key of a patch: use "visibility".');
  });
});

describe('a privilege written with a column', () => {
  it('says a rule decides for whole rows, names the node that limits single columns, and gives its description first; a value with no column keeps the plain refusal', async () => {
    for (const privilege of ['update(body)', 'update:body', 'UPDATE body']) {
      const result = await run('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzAllowAll', privileges: ['select', privilege] }] });

      expect(result.failure.message).toBe(
        `Rule 1 (AuthzAllowAll): "privileges" must list one or more of select, insert, update and delete: a rule decides for whole rows, so ${JSON.stringify(privilege)} names no column; a limit on who may change single columns is the node ${COLUMN_LIMIT_NODE} of the table.`,
      );
      expect(result.failure.calls[0]).toEqual(suggests('describe_node_type', { type: COLUMN_LIMIT_NODE }));
    }
    const plain = await run('set_access', { table_name: 'posts', policies: [{ $type: 'AuthzAllowAll', privileges: ['select', 'edit'] }] });
    expect(plain.failure.message).toBe('Rule 1 (AuthzAllowAll): "privileges" must list one or more of select, insert, update and delete.');
    expect(plain.failure.calls.map((call) => call.tool)).not.toContain('describe_node_type');
    expect(provisions()).toEqual([]);
  });

  it('names a node a table takes, whose parameters list the columns only the person a column names may change', async () => {
    const result = await run('describe_node_type', { type: COLUMN_LIMIT_NODE });

    expect(result.failure).toBeUndefined();
    expect(Object.keys(result.details.type.parameterSchema.properties)).toEqual(expect.arrayContaining(['role_key_field_name', 'protected_field_names']));
  });
});

describe('describe_node_type', () => {
  it('lists the node types a table takes, and none that the backend builds no table with', async () => {
    const result = await run('describe_node_type', {});

    const names = result.details.types.map((type: { name: string }) => type.name);
    expect(names).toEqual(expect.arrayContaining(['DataDirectOwner', 'DataOwnedFields', 'AuthzColumnSecurity', 'CheckOwnedRelation']));
    for (const refused of ['CheckGreaterThan', 'CheckLessThan', 'CheckNotEqual', 'CheckOneOf', 'DataBulk', 'DataDenormalized', 'TableOrganizationSettings', 'TableUserProfiles', 'TableUserSettings', 'AuthzAllowAll']) {
      expect(names).not.toContain(refused);
    }
  });

  it('describes one node type: its parameters and the columns it adds', async () => {
    const node = allNodeTypes.find((entry) => entry.name === 'DataDirectOwner');

    const result = await run('describe_node_type', { type: 'DataDirectOwner' });

    expect(result.details.type).toMatchObject({ name: 'DataDirectOwner', parameterSchema: node.parameter_schema, columns: [{ name: 'owner_id', type: 'uuid', required: true }] });
  });

  it('describes a check with its parameters, and says where it goes, since a table adds it in check_constraints and not as a node', async () => {
    const node = allNodeTypes.find((entry) => entry.name === 'CheckGreaterThan');

    const result = await run('describe_node_type', { type: 'CheckGreaterThan' });

    expect(result.details.type).toEqual({
      name: 'CheckGreaterThan',
      description: node.description,
      columns: [],
      parameterSchema: node.parameter_schema,
      placement: 'Not a node: give it in the check_constraints of a table in a blueprint, as {"$type": "CheckGreaterThan", "name": "<constraint name>", "data": {<its parameters>}}.',
    });
  });
});

describe('describe_policy_type', () => {
  const authz = allNodeTypes.filter((node) => node.category === 'authz');

  it('lists every policy type with its summary and what it needs on the table', async () => {
    const result = await run('describe_policy_type', {});

    expect(result.details.types).toEqual(
      policyNodeTypes.map((node) => ({ name: node.name, summary: node.summary, tableKind: TABLE_NEEDS[node.name]?.kind, ontoExistingTable: expect.stringMatching(/^(yes|no)\b/), risks: node.risks ?? [] }))
    );
    expect(result.details.types.map((type: { name: string }) => type.name)).not.toContain('AuthzColumnSecurity');
  });

  it('gives the risks of each type in the list, in its details and its text', async () => {
    const result = await run('describe_policy_type', {});

    const node = authz.find((entry) => entry.name === 'AuthzAppMemberOwner');
    expect(node.risks.some((risk) => /New app members start unapproved/.test(risk))).toBe(true);
    const type = result.details.types.find((entry: { name: string }) => entry.name === 'AuthzAppMemberOwner');
    expect(type.risks).toEqual(node.risks);
    const lines = [`AuthzAppMemberOwner (onto an existing table: ${type.ontoExistingTable}): ${node.summary}`, ...node.risks.map((risk) => `  risk: ${risk}`)];
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining(lines.join('\n')) });
  });

  it('says in words what the kind of each type means, in its details and its text', async () => {
    const result = await run('describe_policy_type', {});

    expect(result.details.types.find((type: { name: string }) => type.name === 'AuthzDirectOwner').ontoExistingTable).toBe('yes, a Data node adds its columns');
    expect(result.content[0]).toMatchObject({ text: expect.stringContaining('AuthzDirectOwner (onto an existing table: yes, a Data node adds its columns): ') });
    expect(result.content[0]).toMatchObject({ text: expect.not.stringContaining('has-module') });
  });

  it('describes one node: its parameters, its plain words and the columns it needs', async () => {
    const result = await run('describe_policy_type', { type: 'AuthzMemberOwner' });

    const node = authz.find((entry) => entry.name === 'AuthzMemberOwner');
    expect(result.details.type).toEqual({
      name: 'AuthzMemberOwner',
      summary: node.summary,
      tableKind: TABLE_NEEDS.AuthzMemberOwner.kind,
      ontoExistingTable: 'yes, a Data node adds its columns',
      parameterSchema: node.parameter_schema,
      useWhen: node.use_when ?? [],
      avoidWhen: node.avoid_when ?? [],
      risks: node.risks ?? [],
      dataNode: TABLE_NEEDS.AuthzMemberOwner.data_node,
    });
  });
});
