import { allNodeTypes } from 'node-type-registry';

import { accessFindings, columnGaps, DERIVED_KEYS, explainPolicy, policyDifference, resolveEntityTypes, type TableAccessInput, type TablePolicy } from '../src/access';

type Privilege = TablePolicy['privileges'][number];

const ALL: Privilege[] = ['select', 'insert', 'update', 'delete'];
const CHANGES: Privilege[] = ['insert', 'update', 'delete'];
const TEAM = { entity_field: 'entity_id', membership_type: 2 };

function policy(type: string, privileges: Privilege[], data: Record<string, unknown> = {}, extra: Partial<TablePolicy> = {}): TablePolicy {
  return { type, privileges, permissive: true, data, ...extra };
}

// Synthetic readback with extra fields that callers do not need to supply.
const LIVE_NOTES: TablePolicy[] = [
  policy('AuthzEntityMembership', ALL, { sel_field: 'entity_id', sprt_table: 'workspace_members', sprt_schema: 'example', ...TEAM }, { role: 'authenticated' }),
  policy('AuthzNotReadOnly', CHANGES, { sprt_table: 'workspace_members', sprt_schema: 'example', ...TEAM }, { permissive: false, role: 'authenticated' })
];

const LIVE_RAW_COMPOSITE = policy('AuthzComposite', ['select'], {
  BoolExpr: { args: [{ AuthzAppMembership: { is_admin: true } }, { A_Expr: {} }], boolop: 'AND_EXPR' }
});

const TEAM_RULES = [policy('AuthzEntityMembership', ALL, TEAM), policy('AuthzNotReadOnly', CHANGES, TEAM, { permissive: false })];
const PRIVATE = [policy('AuthzAppMemberOwner', ALL, { owner_field: 'owner_id' })];

// A caller's rules in the form the backend stores, with the database's own team kinds only.
const resolved = (policies: TablePolicy[]) => resolveEntityTypes(policies, []).policies;
const only = (policies: TablePolicy[]) => policies.map(({ type, privileges, permissive }) => [type, privileges, permissive]);

describe('the keys the backend derives', () => {
  test('each is a key of the node', () => {
    const nodes = new Map(allNodeTypes.map((node) => [node.name, node]));
    for (const [type, keys] of Object.entries(DERIVED_KEYS)) {
      for (const key of keys) expect([type, key, Boolean(nodes.get(type).parameter_schema.properties[key])]).toEqual([type, key, true]);
    }
  });

  test('with no team kind, the backend keeps a caller\'s member list, so it is not derived', () => {
    const kept = { entity_field: 'entity_id', sprt_schema: 's', sprt_table: 'reviewers' };
    expect(explainPolicy('AuthzEntityMembership', kept)).toContain('The members are read from the table reviewers.');
    expect(explainPolicy('AuthzEntityMembership', { ...kept, membership_type: 2 })).not.toContain('reviewers');
  });
});

describe('policyDifference: two rule sets by meaning (the read-back after a replace)', () => {
  const stored = [...LIVE_NOTES, LIVE_NOTES[1]];

  test('the planned rules against themselves as the backend stores them, the read-only block twice: no difference', () => {
    expect(policyDifference(resolved(TEAM_RULES), stored)).toEqual({ missing: [], unplanned: [] });
  });

  test('a rule that names its tables by id, with conditions, against the form the backend stores: no difference', () => {
    const id = '01a216fe-bbe0-76a3-87a0-d3847fd3b92d';
    const join = [{ local_column: 'entity_id', ref_column: 'id' }];
    const planned = policy('AuthzValueExists', ['select'], { ref_table_id: id, join, conditions: { field: 'kind', op: '=', value: 'a' }, exists: { ref_table_id: id, join } });
    const live = policy('AuthzValueExists', ['select'], {
      ref_table_id: id,
      ref_schema: 'example',
      ref_table: 'projects',
      join,
      conditions_ast: { A_Expr: {} },
      exists: { ref_table_id: id, ref_schema: 'example', ref_table: 'projects', join },
      protected_table_name: 'tasks'
    });
    expect(policyDifference(resolved([planned]), [live])).toEqual({ missing: [], unplanned: [] });
  });

  test('a membership rule against the stored one the backend gave its check function: no difference', () => {
    const planned = policy('AuthzEntityMembership', ['select'], { entity_field: 'id', membership_type: 4 });
    const live = policy('AuthzEntityMembership', ['select'], { ...planned.data, check_function_schema: 'example_private', check_function_name: 'is_member' });
    expect(policyDifference(resolved([planned]), [live])).toEqual({ missing: [], unplanned: [] });
  });

  test('against the union with other rules: those are unplanned', () => {
    const { missing, unplanned } = policyDifference(resolved(TEAM_RULES), [...stored, ...PRIVATE]);
    expect(missing).toEqual([]);
    expect(only(unplanned)).toEqual([['AuthzAppMemberOwner', ALL, true]]);
  });

  test('a planned rule the table does not have is missing', () => {
    expect(only(policyDifference(resolved(TEAM_RULES), [LIVE_NOTES[0]]).missing)).toEqual([['AuthzNotReadOnly', CHANGES, false]]);
  });

  test('a rule that differs in privileges only: only those privileges', () => {
    const fewer = [{ ...LIVE_NOTES[0], privileges: ['select', 'insert'] as Privilege[] }, LIVE_NOTES[1]];
    const { missing, unplanned } = policyDifference(resolved(TEAM_RULES), fewer);
    expect(only(missing)).toEqual([['AuthzEntityMembership', ['update', 'delete'], true]]);
    expect(unplanned).toEqual([]);
    expect(missing[0].data).toEqual(TEAM_RULES[0].data);
  });

  test('a composite against its stored form, with the keys the backend adds to its nodes', () => {
    const planned = [policy('AuthzComposite', ALL, { OR: [{ AuthzEntityMembership: TEAM }, { AuthzDirectOwner: { entity_field: 'owner_id' } }] })];
    const kept = [policy('AuthzComposite', ALL, { OR: [{ AuthzEntityMembership: LIVE_NOTES[0].data }, { AuthzDirectOwner: { entity_field: 'owner_id' } }] })];
    expect(policyDifference(resolved(planned), kept)).toEqual({ missing: [], unplanned: [] });
  });

  test('a stored raw part: unplanned when not planned; the same data is the same; other data differs', () => {
    expect(only(policyDifference(resolved(TEAM_RULES), [...stored, LIVE_RAW_COMPOSITE]).unplanned)).toEqual([['AuthzComposite', ['select'], true]]);
    expect(policyDifference(resolved([LIVE_RAW_COMPOSITE]), [LIVE_RAW_COMPOSITE])).toEqual({ missing: [], unplanned: [] });
    const other = policy('AuthzComposite', ['select'], { BoolExpr: { boolop: 'AND_EXPR', args: [{ A_Expr: {} }, { AuthzAppMembership: {} }] } });
    const { missing, unplanned } = policyDifference(resolved([LIVE_RAW_COMPOSITE]), [other]);
    expect([missing.length, unplanned.length]).toEqual([1, 1]);
  });

  test('the role, a check equal to the policy, and a type the registry does not know', () => {
    expect(only(policyDifference(resolved(TEAM_RULES), TEAM_RULES.map((entry) => ({ ...entry, role: 'public' }))).missing)).toEqual(only(TEAM_RULES));
    const checked = TEAM_RULES.map((entry) => (entry.type === 'AuthzEntityMembership' ? { ...entry, with_check: { type: 'AuthzEntityMembership', data: TEAM } } : entry));
    expect(policyDifference(resolved(TEAM_RULES), checked)).toEqual({ missing: [], unplanned: [] });
    const mystery = policy('AuthzMystery', ['select'], { a: 1, b: 2 });
    expect(policyDifference(resolved([mystery]), [{ ...mystery, data: { b: 2, a: 1 } }])).toEqual({ missing: [], unplanned: [] });
    expect(policyDifference(resolved([mystery]), [{ ...mystery, data: { a: 2, b: 2 } }]).unplanned).toHaveLength(1);
  });
});

describe('a rule that names its team kind by entity_type', () => {
  const ORG_TEAM = { entity_field: 'entity_id', entity_type: 'org' };
  const STORED = { ...TEAM, sel_field: 'entity_id', sprt_table: 'workspace_members', sprt_schema: 'example' };
  const NRO_STORED = { ...TEAM, sprt_table: 'workspace_members', sprt_schema: 'example' };
  const SCOPES = [{ scope: 'channel', membership_type: 3 }];

  test.each<[string, TablePolicy[], TablePolicy[]]>([
    ['the rule alone', [policy('AuthzEntityMembership', ALL, ORG_TEAM)], [policy('AuthzEntityMembership', ALL, STORED)]],
    [
      'inside a composite',
      [policy('AuthzComposite', ALL, { OR: [{ AuthzEntityMembership: ORG_TEAM }, { AuthzDirectOwner: { entity_field: 'owner_id' } }] })],
      [policy('AuthzComposite', ALL, { OR: [{ AuthzEntityMembership: STORED }, { AuthzDirectOwner: { entity_field: 'owner_id' } }] })]
    ],
    [
      'a restrictive AuthzNotReadOnly',
      [policy('AuthzEntityMembership', ALL, TEAM), policy('AuthzNotReadOnly', CHANGES, ORG_TEAM, { permissive: false })],
      [policy('AuthzEntityMembership', ALL, STORED), policy('AuthzNotReadOnly', CHANGES, NRO_STORED, { permissive: false })]
    ]
  ])('the read-back of %s finds no difference', (_label, planned, stored) => {
    expect(policyDifference(resolved(planned), stored)).toEqual({ missing: [], unplanned: [] });
  });

  test('a team kind of the database resolves to its membership type', () => {
    const { policies, problems } = resolveEntityTypes([policy('AuthzEntityMembership', ['select'], { entity_field: 'entity_id', entity_type: 'channel' })], SCOPES);
    expect(problems).toEqual([]);
    expect(policies[0].data).toEqual({ entity_field: 'entity_id', membership_type: 3 });
  });

  test('an entity_type the database does not have, with the near name and the names it has', () => {
    const [problem] = resolveEntityTypes([policy('AuthzComposite', ['select'], { NOT: { AuthzEntityMembership: { entity_field: 'entity_id', entity_type: 'chanel' } } })], SCOPES).problems;
    expect([problem.policy, problem.path, problem.code, problem.meant]).toEqual([0, 'NOT.AuthzEntityMembership.entity_type', 'unknown-entity-type', 'channel']);
    expect(problem.message).toContain('"app", "org" and "channel"');
  });
});

describe('stored rules for a table with an existing id', () => {
  const table: TableAccessInput = {
    policies: [
      policy('AuthzDirectOwner', ['select'], { entity_field: 'id' }),
      policy('AuthzValueExists', ['select'], {
        ref_schema: 'example',
        ref_table: 'reviewers',
        join: [{ local_column: 'id', ref_column: 'document_id' }]
      }),
      policy('AuthzEntityMembership', ['select'], { ...TEAM, entity_field: 'id' }),
      policy('AuthzPeerOwnership', ['select'], { owner_field: 'id', membership_type: 2 }),
      policy('AuthzAppMembership', ['select'], { is_admin: true }),
      LIVE_RAW_COMPOSITE
    ],
    fields: [{ name: 'id', type: 'uuid', required: true, default: null }]
  };

  test('a rule that reads the row\'s own id as the person expects no Data node to have made the column', () => {
    expect(columnGaps(table.fields, table.policies)).toEqual([]);
    expect(accessFindings(table).map((finding) => finding.id)).not.toContain('reused-column-differs');
  });

  test('each stored rule has a sentence', () => {
    for (const rule of table.policies) expect(explainPolicy(rule.type, rule.data)).toMatch(/\.$/);
  });
});
