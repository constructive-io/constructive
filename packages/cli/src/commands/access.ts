import { type CommandContext, type NextStep, toolCommand } from '@agentic-kit/command';
import {
  type AccessFinding,
  AccessPolicyZod,
  addPoliciesTool,
  type DataNodeNeed,
  describePolicyTypeTool,
  explainAccessTool,
  type ExplainedTable,
  setAccessTool,
  setColumnGuardTool,
  type TableFinding,
  type TableKind
} from '@agentic-kit/db-tools';
import { alignColumns as columns, findingLine } from '@agentic-kit/harness';
import { z } from 'zod';

import { changeExamples, CLI_NAME } from '../session';
import { testUserSteps } from './app-members';

type PolicyTypeDetails = Awaited<ReturnType<typeof describePolicyTypeTool.execute>>['details'];

/** The rule shape every access command takes, in the words of its help. */
export const RULE_SHAPE =
  '{"$type": "<rule type>", "privileges": ["select", "insert", "update", "delete"], "permissive": false (optional), "policy_role": "<role>" (optional), ' +
  '"policy_name": "<name>" (optional, for a second rule of one type, role and privilege), "data": {...} (the parameters of its type)}';

/** `--rule`: one rule as a JSON object, repeated for each rule, or one JSON array of rules; at least one. The tool checks each against its type. */
export const RULE_FLAG = z.array(AccessPolicyZod).min(1, { error: 'give at least one rule' }).describe(`A rule as JSON; see "${CLI_NAME} help rules"`);

/** A call of a tool that takes `policies`, as the input of a command that takes `--rule`. */
export const rulesInput = (params: Record<string, unknown>): Record<string, unknown> | undefined => {
  const { policies, ...rest } = params;
  return Array.isArray(policies) ? { ...rest, rule: policies } : undefined;
};

/** The rule an owner-only table starts from: only the person whose id is in its owner_id column reads and changes a row. */
export const OWNER_ONLY_RULE = { $type: 'AuthzDirectOwner', privileges: ['select', 'insert', 'update', 'delete'], data: { entity_field: 'owner_id' } };

/** The Data node that adds the owner_id column the owner-only rule reads. */
export const OWNER_NODE = 'DataDirectOwner';

const CLOSE_TABLE = 'to let no one read or change the rows, give one AuthzDenyAll rule for select, insert, update and delete';

/** The --rule of access set, whose rules replace every rule of the table, so an empty list would leave it none. */
const SET_RULE_FLAG = z
  .array(AccessPolicyZod)
  .min(1, { error: `give at least one rule, since the rules replace every rule of the table; ${CLOSE_TABLE}` })
  .meta({
    description: `A rule as JSON; see "${CLI_NAME} help rules". The rules replace every rule of the table; ${CLOSE_TABLE}.`,
    examples: [[OWNER_ONLY_RULE], [{ $type: 'AuthzDenyAll', privileges: ['select', 'insert', 'update', 'delete'] }]]
  });

const accessTypesStep = (ctx: CommandContext): NextStep => ctx.next(['access', 'types'], 'List the rule types in plain words: who each one lets in, and what it needs on the table');

type FindingFix = (table: ExplainedTable, ctx: CommandContext, finding: AccessFinding) => NextStep[];

const replaceRules: FindingFix = (table, ctx) => [
  ctx.nextFor('access set', { table_name: table.name, rule: { placeholder: 'rule' } }, 'Replace the rules of the table with ones that fix the finding'),
  accessTypesStep(ctx)
];

// The types whose rules may check app membership.
const APP_MEMBER_TYPES = new Set(['AuthzAppMemberOwner', 'AuthzAppMembership', 'AuthzComposite']);

/**
 * The rules of the table with each app owner rule turned into the owner rule that checks no membership, on the same
 * column; the other rules as they are. None when a rule may check app membership in a way no owner rule says.
 */
function ownerRulesInstead(table: ExplainedTable): Array<Record<string, unknown>> | undefined {
  const rules = table.rules.map(({ words: _words, risks: _risks, ...rule }) => {
    if (!APP_MEMBER_TYPES.has(rule.$type)) return rule;
    const { owner_field, ...more } = rule.data as Record<string, unknown>;
    if (rule.$type !== 'AuthzAppMemberOwner' || typeof owner_field !== 'string' || Object.keys(more).length || rule.with_check) return undefined;
    return { ...rule, $type: 'AuthzDirectOwner', data: { entity_field: owner_field } };
  });
  return rules.every(Boolean) ? rules : undefined;
}

const ownOwnerColumn: FindingFix = (table, ctx, finding) => {
  const rules = ownerRulesInstead(table);
  if (!rules) return replaceRules(table, ctx, finding);
  return [
    ctx.next(
      ['access', 'set', table.name, ...rules.flatMap((rule) => ['--rule', JSON.stringify(rule)]), '--dry-run'],
      'If each signed-in person should reach only their own rows: see the plan that checks the owner column and no app membership; nothing changes'
    )
  ];
};

// A table that lets anyone who can use it make a change may be what it is for (a wiki, a shared list), so the step shows a
// plan and changes nothing.
const closeToAnyone: FindingFix = (table, ctx) => [
  ctx.next(
    ['access', 'set', table.name, '--rule', { placeholder: 'rule' }, '--dry-run'],
    'Only if not everyone who can use the table should make this change: see the plan of rules that check who the person is; nothing changes'
  ),
  accessTypesStep(ctx)
];

// access set of the rules the table has keeps them, and grants each role the operations they let it do where the table
// grants it none.
const grantRules: FindingFix = (table, ctx) => [
  ctx.next(
    ['access', 'set', table.name, ...table.rules.flatMap(({ words: _words, risks: _risks, ...rule }) => ['--rule', JSON.stringify(rule)]), '--dry-run'],
    'See the plan that keeps the rules of the table and grants each role what its rules let it do; nothing changes'
  )
];

/** The commands that carry out the fix of a finding, by its id; a finding whose fix no command makes has none. */
const FINDING_FIXES: Record<string, FindingFix> = {
  'owner-outlives-membership': replaceRules,
  'app-membership-on-team-rows': replaceRules,
  'anyone-can-change': closeToAnyone,
  'limit-blocks-outside-grant': replaceRules,
  'write-without-read': replaceRules,
  'raw-part-may-widen': replaceRules,
  'new-app-members-refused': ownOwnerColumn,
  'policy-without-grant': grantRules,
  'granted-without-policy': (table, ctx) => [
    ctx.nextFor('access add', { table_name: table.name, rule: { placeholder: 'rule' } }, 'Add a rule for the operation no one can do'),
    accessTypesStep(ctx)
  ],
  'reused-column-differs': (table, ctx, finding) =>
    (finding.columns ?? []).map((column) =>
      ctx.nextFor('field update', { table_name: table.name, field_name: column, default_value: { placeholder: 'default' } }, `Give ${column} the default its rule expects`)),
  'required-column-not-set': (table, ctx, finding) =>
    (finding.columns ?? []).flatMap((column) => [
      ctx.nextFor('field update', { table_name: table.name, field_name: column, is_required: false }, `Make ${column} optional, so new rows can leave it empty`),
      ctx.nextFor('field delete', { table_name: table.name, field_name: column }, `Drop ${column} and its values`)
    ])
};

/** The findings a change brings, as warnings: a run approved with --yes shows no plan, where they first appear. */
export const findingWarnings = (findings: readonly TableFinding[]): string[] =>
  findings.map((finding) => `${finding.table}: ${findingLine(finding)}`);

/**
 * The commands that fix the findings of the tables, each command once. A table a node of another table made gets the
 * explain of that table, whose rules it copies, since its own rules do not change.
 */
export function explainNext(details: { tables: ExplainedTable[] }, ctx: CommandContext): NextStep[] {
  const steps = details.tables.flatMap((table) =>
    table.derivedFrom
      ? [ctx.nextFor('access explain', { table_name: table.derivedFrom.table }, `See the rules of ${table.derivedFrom.table}, which ${table.name} copies; change them there`)]
      : table.findings.flatMap((finding) => FINDING_FIXES[finding.id]?.(table, ctx, finding) ?? []));
  return steps.filter((step, index) => steps.findIndex((other) => other.command === step.command) === index);
}

/** What a rule of each kind needs when no Data node and no column parameter says more. */
const NEEDS: Record<TableKind, string> = {
  'no-fields': 'no column of the table',
  'has-module': 'the columns its Data node adds',
  'needs-table': 'another table, which its parameters name',
  mixed: 'what its nested rules need',
  'needs-fields': 'the columns its parameters name, which you add'
};


type ParameterSchema = {
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  items?: ParameterSchema;
  default?: unknown;
  description?: string;
  properties?: Record<string, ParameterSchema>;
  required?: string[];
};
type NodeSchema = Pick<ParameterSchema, 'properties' | 'required'>;

function typeWords(schema: ParameterSchema): string {
  if (schema.format === 'column-ref') return 'column';
  if (schema.enum) return `one of ${schema.enum.map((value) => String(value)).join(', ')}`;
  if (schema.type === 'array') return schema.items ? `list of ${typeWords(schema.items)}` : 'list';
  return Array.isArray(schema.type) ? schema.type.join(' or ') : schema.type ?? 'object';
}

const valueWords = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

function neededColumns(type: NonNullable<PolicyTypeDetails['type']>, properties: Record<string, ParameterSchema>): string[] {
  const node = type.dataNode as DataNodeNeed | undefined;
  if (node) {
    return Object.entries(node.columns).map(([parameter, column]) =>
      'name' in column
        ? `${parameter}: the column ${column.name}, which ${node.type} always adds`
        : `${parameter}: a column ${node.type} adds, named by its ${column.param}`
    );
  }
  const named = Object.entries(properties)
    .filter(([, schema]) => schema.format === 'column-ref' || schema.items?.format === 'column-ref')
    .map(([parameter]) => `${parameter}: a column of the table, which you add`);
  return named.length ? named : [type.tableKind ? NEEDS[type.tableKind] : 'not known'];
}

// Each parameter of `schema` as a row, with the parts of an object, or of the items of a list, as rows under it named by their path.
function parameterRows(schema: NodeSchema, path: string): string[][] {
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).flatMap(([name, parameter]) => [
    [
      `    ${path}${name}`,
      typeWords(parameter),
      parameter.default === undefined ? '' : `default ${valueWords(parameter.default)}`,
      required.has(name) ? 'required' : '',
      parameter.description ?? ''
    ],
    ...(parameter.properties ? parameterRows(parameter, `${path}${name}.`) : []),
    ...(parameter.items?.properties ? parameterRows(parameter.items, `${path}${name}[].`) : [])
  ]);
}

/** Each parameter of a node's JSON Schema as an aligned row: its name, type, default, whether it is required, and its description. */
export function parameterLines(parameterSchema: unknown): string[] {
  const parameters = parameterRows((parameterSchema ?? {}) as NodeSchema, '');
  return parameters.length ? columns(parameters) : ['    none'];
}

const takesConditions = (schema: NodeSchema): boolean =>
  Object.entries(schema.properties ?? {}).some(([name, parameter]) => name === 'conditions' || takesConditions(parameter));

// The registry leaves the shape of a condition open: these are the forms the backend's condition builder takes.
const CONDITION_FORMS = [
  '{"field": <column>, "op": <op>, "value": <value>}, on a column of the table the conditions apply to.',
  'op is one of =, !=, >, <, >=, <=, LIKE, NOT LIKE, IS NULL and IS NOT NULL; the last two take no value.',
  'value is a constant, or a function call: {"schema": "jwt_public", "function": "current_user_id"} is the signed-in person.',
  '"ref": {"field": <column>} in place of "value" compares with another column of that table.',
  'A list of conditions must all hold; {"AND": [...]}, {"OR": [...]} and {"NOT": {...}} combine them.'
];

// The backend keeps one rule of a type with the same data whatever its role, so the rule for the signed-in must differ.
const SIGNED_IN_OR_NOT =
  'Signed in or not: give one rule with "policy_role": "anonymous", and for the signed-in the same check inside an AuthzComposite, ' +
  'such as {"$type": "AuthzComposite", "privileges": ["select"], "data": {"AuthzAllowAll": {}}}; a table keeps only one rule of a type with the same data.';

/** With no type, a table of every rule type with its risks under its row, then how to let people in signed in or not; with one, its words, its parameters, and the columns it needs. */
export function typesText(details: PolicyTypeDetails): string {
  if (!details.type) {
    const types = details.types ?? [];
    const rows = types.map((type) => [type.name, type.ontoExistingTable ?? 'not known', type.summary ?? '']);
    const [header, ...lines] = columns([['TYPE', 'ONTO AN EXISTING TABLE', 'WHO IT LETS IN'], ...rows]);
    return [header, ...lines.flatMap((line, index) => [line, ...types[index].risks.map((risk) => `  risk: ${risk}`)]), SIGNED_IN_OR_NOT].join('\n');
  }
  const { type } = details;
  const properties = ((type.parameterSchema ?? {}) as NodeSchema).properties ?? {};
  const label = (name: string, lines: string[]) => lines.map((line) => `  ${name.padEnd(11)} ${line}`);
  return [
    type.name,
    ...(type.summary ? [`  ${type.summary}`] : []),
    `  onto an existing table: ${type.ontoExistingTable ?? 'not known'}`,
    ...label('use when', type.useWhen),
    ...label('avoid when', type.avoidWhen),
    ...label('risk', type.risks),
    '  parameters',
    ...parameterLines(type.parameterSchema),
    ...(takesConditions((type.parameterSchema ?? {}) as NodeSchema) ? ['  a condition', ...CONDITION_FORMS.map((form) => `    ${form}`)] : []),
    '  needs on the table',
    ...neededColumns(type, properties).map((line) => `    ${line}`)
  ].join('\n');
}

/** The line of help that sends a person writing rules to the rule types. */
export const RULE_TYPES_NOTE = `The rule types: ${CLI_NAME} access types, and ${CLI_NAME} access types <type> for one.`;

export const accessEntries = [
  toolCommand(describePolicyTypeTool, {
    name: 'access types',
    summary: 'List the rule types, or show one',
    positionals: ['type'],
    text: typesText,
    examples: [
      { command: `${CLI_NAME} access types` },
      { command: `${CLI_NAME} access types AuthzDirectOwner`, description: 'Before writing --rule for table add, access set or access add' }
    ]
  }),
  toolCommand(explainAccessTool, {
    name: 'access explain',
    summary: 'Explain the rules of a table',
    positionals: ['table_name'],
    examples: [
      { command: `${CLI_NAME} access explain tasks` },
      { command: `${CLI_NAME} access explain`, description: 'Every table of the bound database' }
    ],
    notes: ['It says what each stored rule checks, not who passes it: a finding fires when the structure may let in more people than meant, or lock out people who should pass.'],
    empty: (details) => details.tables.length === 0,
    next: async (details, _params, ctx) => [...explainNext(details, ctx), ...(details.tables.length ? await testUserSteps(ctx) : [])]
  }),
  toolCommand(setAccessTool, {
    name: 'access set',
    summary: 'Replace the rules of a table',
    input: z.object({ table_name: setAccessTool.parameters.shape.table_name, rule: SET_RULE_FLAG }),
    positionals: ['table_name'],
    mapInput: ({ table_name, rule }) => ({ table_name, policies: rule }),
    toInput: rulesInput,
    examples: changeExamples(`access set tasks --rule '${JSON.stringify(OWNER_ONLY_RULE)}'`, { plan: 'See the rules now and after, in words; nothing changes' }),
    notes: [RULE_TYPES_NOTE],
    next: async (_details, params, ctx) => [ctx.nextFor('access explain', { table_name: params.table_name }, 'See the rules the table has now'), ...(await testUserSteps(ctx))]
  }),
  toolCommand(addPoliciesTool, {
    name: 'access add',
    summary: 'Add rules to a table',
    input: z.object({ table_name: addPoliciesTool.parameters.shape.table_name, rule: RULE_FLAG }),
    positionals: ['table_name'],
    mapInput: ({ table_name, rule }) => ({ table_name, policies: rule }),
    toInput: rulesInput,
    notes: [RULE_TYPES_NOTE],
    examples: changeExamples(`access add tasks --rule '{"$type":"AuthzAppMembership","privileges":["select"]}'`, {
      plan: 'See the plan that also lets every member of the app read the rows'
    }),
    warnings: ({ findings }) => findingWarnings(findings),
    next: async (_details, params, ctx) => [ctx.nextFor('access explain', { table_name: params.table_name }, 'See the rules the table has now'), ...(await testUserSteps(ctx))]
  }),
  toolCommand(setColumnGuardTool, {
    name: 'access guard',
    summary: 'Add or replace a column write guard on a table',
    positionals: ['table_name'],
    examples: changeExamples(
      `access guard orders --columns approved_by --rule writable_when --authz '{"$type":"AuthzDirectOwner","data":{"entity_field":"approver_id"}}'`,
      { plan: 'See the column guard plan; nothing changes' }
    ),
    next: async (_details, params, ctx) => [ctx.nextFor('access explain', { table_name: params.table_name }, 'See the rules and column guards the table has now')]
  })
];
