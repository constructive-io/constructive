import { type HarnessTool, listed, type PlanTableAccess, type ToolFailure } from '@agentic-kit/harness';
import type { BlueprintDefinition, BlueprintPolicy, BlueprintRelation, BlueprintTable } from 'node-type-registry';

import { dataNodesForPolicies, fieldsAddedByNodes, type ReadingTable, readLoopFailure, ROW_ID, type TableAccessInput, tablePolicyFromBlueprint, tablesNamedWithSchema, withTableKeys } from '../access';
import { columnsOf, type RelatedColumns } from '../access/words';
import { expandBlueprintDefaults } from '../blueprint/blueprint-defaults';
import { type Blueprint, blueprintProblems, BlueprintZod } from '../blueprint/blueprint-schema';
import { fieldTypeToTypeName, toFieldDefault } from '../blueprint/field-type';
import { BlueprintBuildError, buildBlueprint } from '../blueprint-construction';
import type { ProjectContext } from '../context';
import { DESCRIBE_SCHEMA, failedResult, failureFromError, noRowCreated, type Result, suggest } from '../failure';
import { ownedProjectReady } from '../ready';
import { namesTableAlone, readSchemas, relationTablesMissing, renamed, renameNote, schemasMissing, storedName, storedTableNames, tablesTaken, withPhysicalSchemas, withTableIds } from '../schema-resolve';
import { addedFindings, columnChange, columnPlan, planTableAccess, readTables, type TableFinding } from '../table-access';
import { addedByBackend, readingRule, readOnlyNotes, relatedColumns, rolesFor, ruleProblems, rulesToSend } from './access';
import { tableNodeProblems } from './node-types';

export type ProvisionBlueprintReady = ProjectContext & { ownerId: string; definition: BlueprintDefinition; related?: RelatedColumns };

const isRule = (policy: unknown): policy is BlueprintPolicy => typeof policy === 'object' && policy !== null && typeof (policy as { $type?: unknown }).$type === 'string';

// The rules of a table entry that are rule objects; anything else in the list is the schema's to refuse.
const rulesOf = (table: BlueprintTable): BlueprintPolicy[] => (Array.isArray(table.policies) ? table.policies : []).filter(isRule);

/** The definition with the rules of all its tables changed at once by `change`, which labels each by its table and place. */
async function withRulesChanged(
  definition: BlueprintDefinition,
  change: (rules: BlueprintPolicy[], label: (at: number) => string) => Promise<Result<BlueprintPolicy[]>>,
): Promise<Result<BlueprintDefinition>> {
  const placed = definition.tables.flatMap((table) => rulesOf(table).map((rule, index) => ({ table, rule, index })));
  const label = (at: number) => `Table "${placed[at].table.table_name ?? 'of the module'}", rule ${placed[at].index + 1} (${placed[at].rule.$type})`;
  const changed = await change(placed.map(({ rule }) => rule), label);
  if (changed.kind === 'failed') return changed;
  const tables = definition.tables.map((table) => {
    const own = changed.value.filter((_rule, at) => placed[at].table === table);
    return own.length ? { ...table, policies: (table.policies as unknown[]).map((policy) => (isRule(policy) ? own.shift() : policy)) } : table;
  });
  return { kind: 'ok', value: { ...definition, tables: tables as BlueprintTable[] } };
}

// The backend gives a ref_table alone that names a table of the blueprint that table's id, once it has made them all,
// and then builds the rule; the checks read such a rule with an id there.
const MADE_HERE = '00000000-0000-0000-0000-000000000000';
const asBuilt = (rule: BlueprintPolicy, made: ReadonlySet<string>): BlueprintPolicy => ({
  ...rule,
  data: withTableKeys(rule.data, (named) => (named.idKey === 'ref_table_id' && made.has(named.name) ? { ref_table_id: MADE_HERE } : undefined)) as BlueprintPolicy['data'],
});

// The new tables of a blueprint: the entries that name a table (an entry may attach to a module's table instead).
const newTables = (definition: BlueprintDefinition): Array<BlueprintTable & { table_name: string }> =>
  definition.tables.filter((table): table is BlueprintTable & { table_name: string } => typeof table.table_name === 'string');

// The columns of each new table, by its name: its own fields, the row id, and the columns its nodes add.
function newTableColumns(definition: BlueprintDefinition): RelatedColumns {
  return Object.fromEntries(
    newTables(definition).map((table) => [
      table.table_name,
      [...new Set([ROW_ID, ...(table.fields ?? []).map((field) => field.name), ...fieldsAddedByNodes(table.nodes ?? []).fields.map((column) => column.name)])],
    ]),
  );
}

/**
 * A field of a new table that a node of the table also adds, when the backend cannot keep it: the row id, which the
 * table's own id node makes, or a column of another type than the node's. The backend creates a field before the
 * nodes, and a node keeps a column that exists as it is.
 */
function fieldNodeClash(table: BlueprintTable & { table_name: string }): ToolFailure | null {
  const added = fieldsAddedByNodes(table.nodes ?? []).fields;
  for (const field of table.fields ?? []) {
    const column = added.find((entry) => entry.name === field.name);
    if (field.name === ROW_ID) {
      return {
        code: 'invalid-input',
        message: `Table "${table.table_name}": the field ${ROW_ID} is the row id, which every table gets. Leave it out of the fields.`,
      };
    }
    const type = fieldTypeToTypeName(field.type);
    if (column && column.type !== type) {
      return {
        code: 'invalid-input',
        message:
          `Table "${table.table_name}": the field ${field.name} is ${type}, and ${column.node} adds ${field.name} as ${column.type} for the table's rules or nodes; ` +
          'the backend keeps the field as given, so they cannot work on it.',
        hint: `Leave ${field.name} out of the fields so ${column.node} adds it, or give it the type ${column.type}.`,
      };
    }
  }
  return null;
}

// The keys of a part of a table that hold a name of the part itself, not a column the part reads.
const OWN_NAME_KEYS = new Set(['$type', 'name', 'table_name', 'schema_name']);

// Each place in `value` whose text is a key of `names`, as a dotted path from `path`.
function placesNaming(value: unknown, names: ReadonlyMap<string, string>, path: string): Array<{ path: string; name: string }> {
  if (typeof value === 'string') return names.has(value) ? [{ path, name: value }] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => placesNaming(item, names, `${path}.${index}`));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => (OWN_NAME_KEYS.has(key) ? [] : placesNaming(inner, names, `${path}.${key}`)));
}

const TOP_LEVEL_PARTS = ['indexes', 'unique_constraints', 'check_constraints', 'full_text_searches'] as const;

/**
 * A new table whose fields the backend stores under other names (a part of one letter joins its neighbour), when the
 * table, or a top-level part of the blueprint for it, names such a field as the blueprint gives it: the build looks a
 * field up by its stored name, so it would not find it.
 */
function renamedFieldNamed(table: BlueprintTable & { table_name: string }, definition: BlueprintDefinition): ToolFailure | null {
  const renames = new Map((table.fields ?? []).flatMap((field) => {
    const stored = renamed(field.name);
    return stored ? [[field.name, stored] as const] : [];
  }));
  if (renames.size === 0) return null;
  const places = [
    ...Object.entries(table).flatMap(([key, value]) => (key === 'fields' || OWN_NAME_KEYS.has(key) ? [] : placesNaming(value, renames, key))),
    ...TOP_LEVEL_PARTS.flatMap((part) =>
      ((definition[part] ?? []) as Array<{ table_name?: string }>).flatMap((item, index) =>
        item.table_name === table.table_name ? placesNaming(item, renames, `definition.${part}.${index}`) : [],
      ),
    ),
  ];
  if (places.length === 0) return null;
  const sentences = [...renames].flatMap(([name, stored]) => {
    const at = places.filter((place) => place.name === name).map((place) => place.path);
    if (at.length === 0) return [];
    return [`the backend stores the field "${name}" as "${stored}", but ${listed(at)} name${at.length === 1 ? 's' : ''} it "${name}", so the build would not find it.`];
  });
  return {
    code: 'invalid-input',
    message: `Table "${table.table_name}": ${sentences.map((sentence, index) => (index === 0 ? sentence : sentence[0].toUpperCase() + sentence.slice(1))).join(' ')}`,
    hint: 'Give each such field the name the backend stores, there and everywhere the blueprint names it, or a name the backend stores as it is.',
  };
}

// The field types the backend builds a check of a field's min and max for (of the number; of the length of text), and
// of its regexp; it reads the name of the type whatever its array dimensions.
const NUMBER_TYPES = new Set(['integer', 'int', 'smallint', 'bigint', 'float', 'real']);
const TEXT_TYPES = new Set(['text', 'citext']);

// Types that PostgreSQL has no = with text for, so CheckOneOf, which compares its column with text values, fails on them.
const NOT_TEXT_TYPES = new Set([
  ...NUMBER_TYPES, 'int2', 'int4', 'int8', 'numeric', 'decimal', 'float4', 'float8', 'double precision', 'boolean', 'bool', 'uuid',
  'date', 'time', 'timetz', 'timestamp', 'timestamptz', 'interval', 'json', 'jsonb', 'image', 'upload', 'inet',
]);

const typeName = (type: unknown): string => fieldTypeToTypeName(type).replace(/(\[\])+$/, '');

const minMaxField = (name: string, type: string): string => `{"name": "${name}", "type": "${type}", "min": <lowest>, "max": <highest>}`;

type CheckOn = { what: string; columns: string[] };

/**
 * A new table whose checks the backend cannot build. It names a check after its table and its columns, whatever name
 * the blueprint gives, so two checks on one list of columns get one name: a field's own check of its min, max or
 * regexp first, then the top-level checks, then the table's own. And CheckOneOf compares its column with text values.
 */
function checkConstraintProblem(table: BlueprintTable & { table_name: string }, definition: BlueprintDefinition): ToolFailure | null {
  const types = new Map([
    ...fieldsAddedByNodes(table.nodes ?? []).fields.map((column) => [column.name, column.type] as const),
    ...(table.fields ?? []).map((field) => [field.name, fieldTypeToTypeName(field.type)] as const),
  ]);
  const fieldChecks: CheckOn[] = (table.fields ?? []).flatMap((field) => {
    const type = typeName(field.type);
    const bounded = (field.min != null || field.max != null) && (NUMBER_TYPES.has(type) || TEXT_TYPES.has(type));
    const matched = field.regexp != null && TEXT_TYPES.has(type);
    return bounded || matched ? [{ what: `the field ${field.name}'s own check (of its min, max or regexp)`, columns: [field.name] }] : [];
  });
  const checks = [
    ...(definition.check_constraints ?? []).filter((check) => check.table_name === table.table_name),
    ...(table.check_constraints ?? []),
  ] as Array<{ $type: string; data?: { column?: string; columns?: string[]; values?: unknown } }>;
  const placed = [...fieldChecks, ...checks.map((check) => ({ what: check.$type, columns: check.data?.column ? [check.data.column] : check.data?.columns ?? [] }))]
    .filter((check) => check.columns.length > 0);
  for (const [index, check] of placed.entries()) {
    const twin = placed.slice(0, index).find((other) => other.columns.join('_') === check.columns.join('_'));
    if (!twin) continue;
    const [column] = check.columns;
    const type = check.columns.length === 1 ? typeName(types.get(column)) : '';
    return {
      code: 'invalid-input',
      message:
        `Table "${table.table_name}": ${twin.what} and ${check.what} on ${check.columns.join(', ')} get the same constraint name, ` +
        'because the backend names a check after its table and its columns, so the build would fail.',
      hint:
        (NUMBER_TYPES.has(type) ? `For a range on one column, give the field "min" and "max", which are both included, in place of the checks: ${minMaxField(column, type)}. ` : '') +
        'A table takes one check for each list of columns.',
    };
  }
  for (const check of checks) {
    const column = check.data?.column;
    const type = column === undefined ? undefined : types.get(column);
    if (check.$type !== 'CheckOneOf' || type === undefined || !(type.endsWith('[]') || NOT_TEXT_TYPES.has(type))) continue;
    return {
      code: 'invalid-input',
      message: `Table "${table.table_name}": CheckOneOf compares ${column} with its values as text, and ${column} is ${type}, so the build would fail.`,
      hint:
        (NUMBER_TYPES.has(type) ? `For a range of numbers, give the field "min" and "max", which are both included: ${minMaxField(column, type)}. ` : '') +
        'CheckOneOf fits a column of text.',
    };
  }
  return null;
}

/**
 * The checks of a blueprint that need no backend: the node types of each table, each rule's shape and data against
 * its node (the columns of the other tables it reads included), the rules each table sends (`rulesToSend`), the
 * registry's blueprint JSON Schema over what the backend would receive, and for each new table its fields beside its
 * nodes, the fields named by a name the backend does not store, the checks it cannot build, the columns its rules read
 * and the Data nodes that add them, and a rule that reads its own table into a loop PostgreSQL refuses. It answers the
 * definition with each table's rules as the backend creates them.
 */
function blueprintChecks(definition: BlueprintDefinition, context: { roles: readonly string[] | undefined; related: RelatedColumns }): Result<BlueprintDefinition> {
  const nodes = tableNodeProblems(definition.tables);
  if (nodes) return { kind: 'failed', failure: nodes };
  const made = new Set(newTables(definition).map((table) => table.table_name));
  const tables: BlueprintTable[] = [];
  for (const table of definition.tables) {
    const name = table.table_name ?? 'of the module';
    const policies = rulesOf(table);
    // A rule list that is not a list of rules is the schema's to say.
    if (policies.length !== (Array.isArray(table.policies) ? table.policies.length : 0)) {
      tables.push(table);
      continue;
    }
    const label = (index: number) => `Table "${name}", rule ${index + 1} (${policies[index].$type})`;
    const rules = ruleProblems(policies.map((rule) => asBuilt(rule, made)), { roles: context.roles, inBlueprint: true, withCheck: true, columnsOf: columnsOf(context.related) }, label);
    if (rules) return { kind: 'failed', failure: rules };
    const sent = rulesToSend(policies, { defaultRole: 'authenticated', label });
    if (sent.kind === 'failed') return sent;
    tables.push(Array.isArray(table.policies) ? { ...table, policies: sent.value } : table);
  }
  const checked = { ...definition, tables };
  const problems = blueprintProblems({ ...checked, tables: tables.map((table) => (Array.isArray(table.policies) ? { ...table, policies: table.policies.map((rule) => (isRule(rule) ? asBuilt(rule, made) : rule)) } : table)) });
  if (problems.length) {
    return {
      kind: 'failed',
      failure: {
        code: 'invalid-input',
        message: `The blueprint is not valid: ${problems.join(' ')}`,
        hint: 'Fix each place the message names.',
      },
    };
  }
  const readings: ReadingTable[] = [];
  for (const table of newTables(checked)) {
    const clash = fieldNodeClash(table) ?? renamedFieldNamed(table, checked) ?? checkConstraintProblem(table, checked);
    if (clash) return { kind: 'failed', failure: clash };
    const rules = (table.policies ?? []).map(tablePolicyFromBlueprint);
    const columns = [...(table.fields ?? []).map(({ name }) => name), ...fieldsAddedByNodes(table.nodes ?? []).fields.map(({ name }) => name)];
    const needed = dataNodesForPolicies(rules.flatMap((rule) => rule.with_check ? [rule, { type: rule.with_check.type, data: rule.with_check.data ?? {} }] : [rule]), new Set(columns));
    if (needed.problems.length) return { kind: 'failed', failure: { code: 'invalid-input', message: `Table "${table.table_name}": ${needed.problems.join(' ')}` } };
    const change = columnChange(table.table_name, (table.fields ?? []).map(({ name }) => ({ name })), table.nodes ?? [], rules);
    if (change.kind === 'failed') return { kind: 'failed', failure: { ...change.failure, message: `Table "${table.table_name}": ${change.failure.message}` } };
    readings.push({ name: table.table_name, rules: ((table.policies ?? []) as BlueprintPolicy[]).map(readingRule) });
  }
  // A rule of a new table reads the blueprint's tables by name, or tables that exist before it, whose rules cannot read
  // a new one, so a loop runs only through new tables.
  const loop = readLoopFailure(readings, readings);
  if (loop) return { kind: 'failed', failure: loop };
  return { kind: 'ok', value: checked };
}

// Each schema the blueprint names: a table's own, an end of a relation, and the table of a top-level index or constraint.
function schemasNamed(definition: BlueprintDefinition): string[] {
  const items = [definition.indexes, definition.unique_constraints, definition.check_constraints, definition.full_text_searches].flatMap((list) => (list ?? []) as Array<{ schema_name?: string }>);
  return [
    ...definition.tables.map((table) => table.schema_name),
    ...(definition.relations ?? []).flatMap((relation) => [relation.source_schema, relation.target_schema]),
    ...items.map((item) => item.schema_name),
  ].filter((name): name is string => typeof name === 'string');
}

/** The first rule that names a table of the blueprint with a schema, as a failure, or null. */
function blueprintTableWithSchema(definition: BlueprintDefinition): ToolFailure | null {
  const made = new Set(newTables(definition).map((table) => table.table_name));
  for (const table of definition.tables) {
    for (const [index, rule] of rulesOf(table).entries()) {
      const [named] = tablesNamedWithSchema(rule.data).filter(({ name }) => made.has(name));
      if (!named) continue;
      const { name, idKey, schemaKey, tableKey } = named;
      return {
        code: 'invalid-input',
        message:
          `Table "${table.table_name ?? 'of the module'}", rule ${index + 1} (${rule.$type}): "${schemaKey}" and "${tableKey}" name ${name}, a table of this blueprint. ` +
          `The backend builds a rule that gives a schema at once, before the later tables of the blueprint exist, and a rule that names a table of the blueprint by "${tableKey}" alone once all of them do.`,
        hint: `For another table named ${name}, give its "${idKey}".`,
        calls: [suggest('describe_policy_type', { type: rule.$type }, `Name ${name}, a table of this blueprint, by "${tableKey}" alone, with no "${schemaKey}"`)],
      };
    }
  }
  return null;
}

/**
 * What provision_blueprint checks before it changes anything: an owned
 * project, a blueprint the registry's JSON Schema takes once its defaults are
 * filled in, rules that fit their nodes and the roles of the database and
 * that name its own tables without a schema, the schemas it names, none of its
 * new tables yet, and the tables its relations name.
 */
export async function provisionBlueprintReady(params: Blueprint, cwd: string): Promise<Result<ProvisionBlueprintReady>> {
  const ready = await ownedProjectReady(cwd);
  if (ready.kind === 'failed') return ready;
  const expanded = expandBlueprintDefaults(params.definition as unknown as Record<string, unknown>) as unknown as BlueprintDefinition;
  const withSchema = blueprintTableWithSchema(expanded);
  if (withSchema) return { kind: 'failed', failure: withSchema };
  const rules = expanded.tables.flatMap(rulesOf);
  const roles = await rolesFor(ready.value, rules);
  if (roles.kind === 'failed') return roles;
  const newNames = new Set(newTables(expanded).map((table) => table.table_name));
  const existingTables = namesTableAlone(rules, newNames) ? await readTables(ready.value) : undefined;
  if (existingTables?.kind === 'failed') return existingTables;
  const withIds = await withRulesChanged(expanded, (all, label) => withTableIds(ready.value, all, existingTables?.value ?? [], label, newNames));
  if (withIds.kind === 'failed') return withIds;
  const existing = await relatedColumns(ready.value, withIds.value.tables.flatMap(rulesOf), existingTables?.value);
  if (existing.kind === 'failed') return existing;
  const related = existing.value ? { ...existing.value, ...newTableColumns(expanded) } : undefined;
  const checked = blueprintChecks(withIds.value, { roles: roles.value, related });
  if (checked.kind === 'failed') return checked;
  const physical = await withRulesChanged(checked.value, (all, label) => withPhysicalSchemas(ready.value, all, label));
  if (physical.kind === 'failed') return physical;
  const definition = physical.value;
  const named = schemasNamed(definition);
  const schemas = named.length ? await readSchemas(ready.value) : { kind: 'ok' as const, value: new Map<string, string>() };
  if (schemas.kind === 'failed') return schemas;
  const missingSchema = named.length ? schemasMissing(named, schemas.value) : null;
  if (missingSchema) return { kind: 'failed', failure: missingSchema };
  const made = newTables(definition);
  const taken = await tablesTaken(ready.value, made.map((table) => ({ name: table.table_name, ...(table.schema_name ? { schema: table.schema_name } : {}) })), schemas.value);
  if (taken) return { kind: 'failed', failure: taken };
  const missing = await relationTablesMissing(ready.value, made.map((table) => table.table_name), (definition.relations ?? []) as BlueprintRelation[], schemas.value);
  if (missing) return { kind: 'failed', failure: missing };
  return { kind: 'ok', value: { ...ready.value, definition, ...(related ? { related } : {}) } };
}

// The access of each table a blueprint creates, then of the junction table of each many-to-many relation: its rules
// and grants as the backend receives them, with the read-only limit the backend adds beside a team rule, its own fields
// and the columns its nodes add (a new table has no rows), and the names the backend stores differently.
type Junction = { $type: 'RelationManyToMany'; junction_table_name: string; junction_table_id?: string; policies?: BlueprintPolicy[]; grants?: TableAccessInput['grants'] };

// The junction tables the relations make, with the name they give: the build makes each with row security on.
const newJunctions = (definition: BlueprintDefinition): Junction[] =>
  ((definition.relations ?? []) as unknown as Junction[]).filter(
    (relation) => relation.$type === 'RelationManyToMany' && typeof relation.junction_table_name === 'string' && relation.junction_table_id == null,
  );

function junctionPlan({ junction_table_name: name, policies = [], grants }: Junction): PlanTableAccess {
  const rules = policies.filter(isRule);
  const access = planTableAccess(name, undefined, { policies: [...rules.map(tablePolicyFromBlueprint), ...addedByBackend(rules, grants)], grants, rls_enabled: true });
  const notes = [renameNote('table', name), ...readOnlyNotes(rules, grants)].filter((note): note is string => note !== undefined);
  return { ...access, ...(notes.length ? { notes } : {}) };
}

export const provisionBlueprintPlan = ({ definition, related }: Pick<ProvisionBlueprintReady, 'definition' | 'related'>): PlanTableAccess[] => [
  ...definition.tables.flatMap((table) => {
    if (typeof table.table_name !== 'string') return [];
    const policies = (table.policies ?? []) as BlueprintPolicy[];
    const grants = table.grants as TableAccessInput['grants'];
    const rules = policies.map(tablePolicyFromBlueprint);
    // The blueprint was refused before this when a rule reads a column the table will not have.
    const change = columnChange(table.table_name, (table.fields ?? []).map(({ name }) => ({ name })), table.nodes ?? [], rules);
    const columns = change.kind === 'ok' ? change.value : { added: [], reused: [], failsIfRows: [], fields: [], notes: [] };
    const own = (table.fields ?? []).map((field) => ({
      name: field.name,
      required: field.is_required === true,
      default: typeof field.default === 'object' ? field.default : toFieldDefault(field.default) ?? null,
      type: fieldTypeToTypeName(field.type),
    }));
    const access = planTableAccess(table.table_name, undefined, {
      policies: [...rules, ...addedByBackend(policies, grants)],
      grants,
      rls_enabled: table.use_rls !== false,
      fields: [...own, ...columns.fields],
      ...(related ? { related } : {}),
    });
    const names = [renameNote('table', table.table_name), ...(table.fields ?? []).map((field) => renameNote('field', field.name))];
    const notes = [...names.filter((note): note is string => note !== undefined), ...readOnlyNotes(policies, grants), ...columns.notes];
    return [{ ...access, ...(table.schema_name ? { schema: table.schema_name } : {}), ...columnPlan(columns, false), ...(notes.length ? { notes } : {}) }];
  }),
  ...newJunctions(definition).map(junctionPlan),
];

type ProvisionedField = {
  /** As the backend stored it. */
  name: string;
  /** The name the blueprint gave, when the backend stored another. */
  requestedName?: string;
  type: string;
  isRequired: boolean;
  defaultValue: string | null;
};

type ProvisionedTable = {
  /** As the backend stored it. */
  name: string;
  /** The name the blueprint gave, when the backend stored another. */
  requestedName?: string;
  fields: ProvisionedField[];
  policies: string[];
  relationCount: number;
};

/** A junction table a many-to-many relation of the blueprint made, as the backend stored it, and the tables it links. */
type JunctionTable = { name: string; links: [string, string] };

export type ProvisionBlueprintDetails = {
  /** The tables the build made: those of the blueprint, and the junction tables of its relations. */
  created: number;
  total: number;
  tables: ProvisionedTable[];
  junctionTables: JunctionTable[];
  error: string | null;
  /**
   * The construction the backend queued, also when the build then failed or
   * the wait gave up: the build carries on, so calling again would build the
   * same tables twice. Null when nothing was queued.
   */
  constructionId: string | null;
  /** The findings of the access of each new table, as the plan gave them, under the table names given. */
  findings: TableFinding[];
};

function formatText(name: string, details: ProvisionBlueprintDetails): string {
  const lines = [`Created ${details.created} table${details.created === 1 ? '' : 's'} from "${name}":`];
  for (const table of details.tables) {
    const parts = [
      ...(table.requestedName ? [`stored from "${table.requestedName}"`] : []),
      `${table.fields.length} field${table.fields.length === 1 ? '' : 's'}`,
      ...table.fields.filter((field) => field.requestedName).map((field) => `field ${field.name} stored from "${field.requestedName}"`),
    ];
    if (table.relationCount > 0) {
      parts.push(`${table.relationCount} relation${table.relationCount === 1 ? '' : 's'}`);
    }
    if (table.policies.length > 0) {
      parts.push(`policies: ${table.policies.map((policy) => policy.replace(/^Authz/, '')).join(', ')}`);
    }
    lines.push(`  - ${table.name} (${parts.join(', ')})`);
  }
  for (const junction of details.junctionTables) lines.push(`  - ${junction.name} (the junction table of ${junction.links[0]} and ${junction.links[1]})`);
  return lines.join('\n');
}

const typeText = (type: unknown): string => (typeof type === 'string' ? type : JSON.stringify(type));
const defaultText = (value: unknown): string | null => (value == null ? null : typeof value === 'string' ? value : JSON.stringify(value));

export const provisionBlueprintTool: HarnessTool<typeof BlueprintZod, ProvisionBlueprintDetails> = {
  name: 'provision_blueprint',
  label: 'Provision blueprint',
  description:
    'Create one or more related tables (with fields, access rules, relations, indexes and constraints) in the project database from a blueprint definition. Always put related tables in a SINGLE call so relations are created together.',
  promptSnippet: 'provision_blueprint: create new tables from scratch in a single call (fields, rules, relations, indexes). Read the schema first. Gated.',
  parameters: BlueprintZod,
  effect: 'write',
  async execute(input, ctx) {
    const params = input as unknown as Blueprint;
    const empty: ProvisionBlueprintDetails = {
      created: 0,
      total: 0,
      tables: [],
      junctionTables: [],
      error: null,
      constructionId: null,
      findings: [],
    };

    const ready = await provisionBlueprintReady(params, ctx.cwd);
    if (ready.kind === 'failed') return failedResult(ready.failure, empty);
    const { modules, databaseId, schemaId, ownerId, definition } = ready.value;
    const uniqueName = `${params.name}_${Date.now()}`;
    const made = newTables(definition);

    try {
      const createResult = await modules.blueprint
        .create({
          data: {
            ownerId,
            databaseId,
            name: uniqueName,
            displayName: params.name,
            description: params.description,
            definition: definition as unknown as Record<string, unknown>,
          },
          select: { id: true, name: true },
        })
        .unwrap();

      const blueprintId = createResult.createBlueprint?.blueprint?.id;
      if (!blueprintId) return failedResult(noRowCreated(`Failed to create the blueprint "${params.name}"`, DESCRIBE_SCHEMA), empty);

      const { constructionId, tables } = await buildBlueprint(
        modules,
        { blueprintId, schemaId },
        { signal: ctx.signal },
      );
      // The construction maps each table name of the blueprint to its id; the stored name is read back by id.
      const stored = await storedTableNames(ready.value, Object.values(tables)).catch(() => new Map<string, string>());
      const named = <T extends object>(given: string, as: string | undefined, rest: T) =>
        as && as !== given ? { name: as, requestedName: given, ...rest } : { name: given, ...rest };

      const relations = (definition.relations ?? []) as Array<{ $type?: string; source_table?: string; target_table?: string; junction_table_name?: string }>;
      const junctionTables = relations.flatMap((relation): JunctionTable[] =>
        relation.$type === 'RelationManyToMany' && relation.junction_table_name
          ? [{ name: storedName(relation.junction_table_name) ?? relation.junction_table_name, links: [relation.source_table, relation.target_table] }]
          : [],
      );
      const given = new Map(params.definition.tables.filter((table) => typeof table.table_name === 'string').map((table) => [table.table_name, table]));
      const details: ProvisionBlueprintDetails = {
        created: made.length + junctionTables.length,
        total: made.length + junctionTables.length,
        tables: made.map((table) =>
          named(table.table_name, stored.get(tables[table.table_name]) ?? storedName(table.table_name), {
            fields: (given.get(table.table_name)?.fields ?? []).map((field) =>
              named(field.name, storedName(field.name), { type: typeText(field.type), isRequired: field.is_required ?? false, defaultValue: defaultText(field.default) }),
            ),
            policies: [...new Set((table.policies ?? []).map((policy) => policy.$type))],
            relationCount: relations.filter((relation) => relation.source_table === table.table_name).length,
          }),
        ),
        junctionTables,
        error: null,
        constructionId,
        findings: addedFindings(provisionBlueprintPlan(ready.value)),
      };
      return { content: [{ type: 'text', text: formatText(params.name, details) }], details };
    } catch (err) {
      const failure = failureFromError(err, `Failed to provision "${params.name}"`);
      return failedResult(failure, {
        created: 0,
        total: made.length,
        tables: [],
        junctionTables: [],
        error: failure.message,
        constructionId: err instanceof BlueprintBuildError ? err.constructionId : null,
        findings: [],
      });
    }
  },
};
