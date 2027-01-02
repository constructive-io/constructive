import { type BlueprintRealtime, blueprintRealtimes, blueprintTableWords, type HarnessTool, listed, type PlanTableAccess, realtimeWords, type ToolFailure } from '@agentic-kit/harness';
import type { BlueprintDefinition, BlueprintPolicy, BlueprintRelation, BlueprintTable } from 'node-type-registry';

import {
  columnsReadByPolicies,
  dataNodesForPolicies,
  fieldsAddedByNodes,
  type ReadingTable,
  readLoopFailure,
  ROW_ID,
  type TableAccessInput,
  tableColumnsRead,
  type TableNamedAlone,
  tablePolicyFromBlueprint,
  tablesNamedAlone,
  tablesNamedWithSchema,
  withTableKeys,
} from '../access';
import { isObject } from '../access/policies';
import { columnsOf, type RelatedColumns } from '../access/words';
import { expandBlueprintDefaults } from '../blueprint/blueprint-defaults';
import { type Blueprint, blueprintDefaultProblems, blueprintProblems, BlueprintZod } from '../blueprint/blueprint-schema';
import { fieldTypeToTypeName, toFieldDefault } from '../blueprint/field-type';
import { BlueprintBuildError, buildBlueprint } from '../blueprint-construction';
import type { ProjectContext } from '../context';
import { DESCRIBE_SCHEMA, failedResult, failureFromError, noRowCreated, type Result, suggest } from '../failure';
import { ownedProjectReady } from '../ready';
import { namedOnce, readSchemas, relationTablesMissing, renamed, renameNote, schemasMissing, storedName, storedTableNames, tablesTaken, withPhysicalSchemas, withTableIds } from '../schema-resolve';
import { addedFindings, columnChange, columnPlan, planTableAccess, readTables, type TableFinding } from '../table-access';
import { addedByBackend, readingRule, readOnlyNotes, relatedColumns, rolesFor, ruleProblems, rulesToSend } from './access';
import { tableNodeProblems } from './node-types';

export type ProvisionBlueprintReady = ProjectContext & { ownerId: string; definition: BlueprintDefinition; related?: RelatedColumns };

const isRule = (policy: unknown): policy is BlueprintPolicy => typeof policy === 'object' && policy !== null && typeof (policy as { $type?: unknown }).$type === 'string';

// An entry of a blueprint that takes rules: a table entry, or a many-to-many relation, whose rules go to its junction table.
type RuleEntry = { policies?: unknown };

// The rules of an entry that are rule objects; anything else in the list is the schema's to refuse.
const rulesOf = (entry: RuleEntry): BlueprintPolicy[] => (Array.isArray(entry.policies) ? entry.policies : []).filter(isRule);

// A relation of a blueprint, with the keys the build reads.
type RelationEntry = RuleEntry & {
  $type?: string;
  source_table?: string;
  target_table?: string;
  field_name?: string;
  is_required?: boolean;
  junction_table_name?: string;
  junction_table_id?: string;
  source_field_name?: string;
  target_field_name?: string;
  nodes?: BlueprintTable['nodes'];
  grants?: TableAccessInput['grants'];
};

const relationsOf = (definition: BlueprintDefinition): RelationEntry[] => (definition.relations ?? []) as unknown as RelationEntry[];

const manyToMany = (relation: RelationEntry): boolean => relation.$type === 'RelationManyToMany';

const relationLabel = (index: number): string => `Relation ${index + 1} (RelationManyToMany)`;

/** Each entry of a blueprint that takes rules, with the words that name it in a message. */
const ruleEntries = (definition: BlueprintDefinition): Array<{ entry: RuleEntry; label: string }> => [
  ...definition.tables.map((table) => ({ entry: table as RuleEntry, label: `Table "${table.table_name ?? 'of the module'}"` })),
  ...relationsOf(definition).flatMap((relation, index) => (manyToMany(relation) ? [{ entry: relation, label: relationLabel(index) }] : [])),
];

/** The definition with the rule list of each entry that has one replaced by `change` of that list. */
function withRuleLists(definition: BlueprintDefinition, change: (policies: unknown[], entry: RuleEntry) => unknown[]): BlueprintDefinition {
  const changed = <T extends RuleEntry>(entry: T): T => (Array.isArray(entry.policies) ? { ...entry, policies: change(entry.policies, entry) } : entry);
  return {
    ...definition,
    tables: definition.tables.map(changed),
    ...(definition.relations ? { relations: relationsOf(definition).map((relation) => (manyToMany(relation) ? changed(relation) : relation)) as unknown as BlueprintRelation[] } : {}),
  };
}

/** The definition with the rules of all its entries changed at once by `change`, which labels each by its entry and place. */
async function withRulesChanged(
  definition: BlueprintDefinition,
  change: (rules: BlueprintPolicy[], label: (at: number) => string) => Promise<Result<BlueprintPolicy[]>>,
): Promise<Result<BlueprintDefinition>> {
  const placed = ruleEntries(definition).flatMap(({ entry, label }) => rulesOf(entry).map((rule, index) => ({ entry, rule, where: `${label}, rule ${index + 1} (${rule.$type})` })));
  const changed = await change(placed.map(({ rule }) => rule), (at) => placed[at].where);
  if (changed.kind === 'failed') return changed;
  return {
    kind: 'ok',
    value: withRuleLists(definition, (policies, entry) => {
      const own = changed.value.filter((_rule, at) => placed[at].entry === entry);
      return policies.map((policy) => (isRule(policy) ? own.shift() : policy));
    }),
  };
}

// The backend gives a ref_table alone the id of the table it names, a table of the blueprint before one that exists,
// and then builds the rule; the checks read such a rule with that id, MADE_HERE for a table the blueprint makes.
const MADE_HERE = '00000000-0000-0000-0000-000000000000';
const asBuilt = (rule: BlueprintPolicy, ids: ReadonlyMap<string, string>): BlueprintPolicy => ({
  ...rule,
  data: withTableKeys(rule.data, (named) => (named.idKey === 'ref_table_id' && ids.has(named.name) ? { ref_table_id: ids.get(named.name) } : undefined)) as BlueprintPolicy['data'],
  ...(rule.with_check
    ? {
      with_check: {
        ...rule.with_check,
        data: withTableKeys(rule.with_check.data, (named) => (named.idKey === 'ref_table_id' && ids.has(named.name) ? { ref_table_id: ids.get(named.name) } : undefined)) as NonNullable<BlueprintPolicy['with_check']>['data'],
      },
    }
    : {}),
});

// Whether the backend builds a rule of a table after the relations: it names a table by "ref_table" alone, which the
// backend resolves once every table of the blueprint is made. It builds every other rule with its table.
const builtAfterRelations = (rule: BlueprintPolicy): boolean =>
  tablesNamedAlone(rule.data).some(({ idKey }) => idKey === 'ref_table_id') ||
  (rule.with_check ? tablesNamedAlone(rule.with_check.data).some(({ idKey }) => idKey === 'ref_table_id') : false);

// The new tables of a blueprint: the entries that name a table (an entry may attach to a module's table instead).
const newTables = (definition: BlueprintDefinition): Array<BlueprintTable & { table_name: string }> =>
  definition.tables.filter((table): table is BlueprintTable & { table_name: string } => typeof table.table_name === 'string');

// The many-to-many relations that make a junction table, with the name they give it.
const newJunctions = (definition: BlueprintDefinition): Array<{ relation: RelationEntry & { junction_table_name: string }; index: number }> =>
  relationsOf(definition).flatMap((relation, index) =>
    manyToMany(relation) && typeof relation.junction_table_name === 'string' && relation.junction_table_id == null ? [{ relation: relation as RelationEntry & { junction_table_name: string }, index }] : [],
  );

// The names of the tables a blueprint makes: its new tables, and the junction tables of its relations.
const madeNames = (definition: BlueprintDefinition): Set<string> =>
  new Set([...newTables(definition).map((table) => table.table_name), ...newJunctions(definition).map(({ relation }) => relation.junction_table_name)]);

/** A column a relation of a blueprint adds to a table: the relation's place and type, the table it links to, and whether it is required. */
type RelationColumn = { relation: number; type: string; links: string | undefined; required: boolean };

/**
 * The columns the relations of a blueprint add, by table name and column: a RelationBelongsTo or RelationHasOne adds its
 * field to its source table, a RelationHasMany to its target table, and a RelationManyToMany its two link columns to its
 * junction table. A table in `derived` gets a column whose name the backend derives, so its list is not whole.
 */
function relationColumns(definition: BlueprintDefinition): { columns: Map<string, Map<string, RelationColumn>>; derived: Set<string> } {
  const columns = new Map<string, Map<string, RelationColumn>>();
  const derived = new Set<string>();
  const add = (table: string | undefined, column: string | undefined, entry: RelationColumn) => {
    if (table === undefined) return;
    if (typeof column !== 'string') derived.add(table);
    else columns.set(table, (columns.get(table) ?? new Map()).set(column, entry));
  };
  relationsOf(definition).forEach((relation, index) => {
    const at = { relation: index + 1, type: String(relation.$type) };
    if (relation.$type === 'RelationBelongsTo' || relation.$type === 'RelationHasOne') {
      add(relation.source_table, relation.field_name, { ...at, links: relation.target_table, required: relation.is_required ?? true });
    } else if (relation.$type === 'RelationHasMany') {
      add(relation.target_table, relation.field_name, { ...at, links: relation.source_table, required: relation.is_required ?? true });
    } else if (manyToMany(relation) && relation.junction_table_id == null) {
      add(relation.junction_table_name, relation.source_field_name, { ...at, links: relation.source_table, required: true });
      add(relation.junction_table_name, relation.target_field_name, { ...at, links: relation.target_table, required: true });
    }
  });
  return { columns, derived };
}

// The name of a new table's row id: the one its DataId gives, else the default.
function rowIdOf(added: ReadonlyArray<{ name: string; node: string }>): string {
  return added.find((column) => column.node === 'DataId')?.name ?? ROW_ID;
}

// The columns of each new table, by its name: its own fields, the row id, and the columns its nodes add.
function newTableColumns(definition: BlueprintDefinition): RelatedColumns {
  return Object.fromEntries(
    newTables(definition).map((table) => {
      const added = fieldsAddedByNodes(table.nodes ?? []).fields;
      return [table.table_name, [...new Set([rowIdOf(added), ...(table.fields ?? []).map((field) => field.name), ...added.map((column) => column.name)])]];
    }),
  );
}

/**
 * A field of a new table that a node of the table also adds, when the backend cannot keep it: the row id, which the
 * table's own id node makes, or a column of another type than the node's. The backend creates a field before the
 * nodes, and a node keeps a column that exists as it is.
 */
function fieldNodeClash(table: BlueprintTable & { table_name: string }): ToolFailure | null {
  const added = fieldsAddedByNodes(table.nodes ?? []).fields;
  const rowId = rowIdOf(added);
  for (const field of table.fields ?? []) {
    const column = added.find((entry) => entry.name === field.name);
    if (field.name === rowId) {
      return {
        code: 'invalid-input',
        message: `Table "${table.table_name}": the field ${rowId} is the row id, which every table gets. Leave it out of the fields.`,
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

/** The columns of a new table, or of a junction table, at each step of the build. */
type ColumnsAtBuild = {
  /** The columns it has when the backend builds its nodes and rules: its fields and the columns its nodes add. */
  own: ReadonlySet<string>;
  /** Whether `own` holds every such column: the columns of each node are known. */
  whole: boolean;
  /** The columns the relations of the blueprint add to it after that. */
  later: ReadonlyMap<string, RelationColumn>;
  /** Whether `later` holds every such column: no relation leaves the backend to derive the name of one. */
  laterWhole: boolean;
  /** For a junction table: its two link columns and the tables they link to. */
  junction?: { links: Array<string | undefined>; ends: Array<string | undefined> };
};

// The way to give a junction table its link columns before its nodes and rules: as a table of the blueprint, whose
// fields the backend makes first, with a relation to each end, which links the column that is there.
function junctionAsTable(table: string, { links, ends }: NonNullable<ColumnsAtBuild['junction']>): string {
  const [source, target] = links.map((link, index) => link ?? `a link column to ${ends[index]}`);
  return (
    `Write ${table} as a table of the blueprint, with ${source} and ${target} in its fields ("is_required": true) and the relation's nodes and rules, ` +
    `and a RelationBelongsTo from it to ${ends[0]} on ${source} and one to ${ends[1]} on ${target}, in place of the RelationManyToMany.`
  );
}

// A rule the backend builds with its table that reads a column a relation adds to `table` later, as a failure, with the
// two ways that work: the column in the fields of the table, which the relation then links, or the rule built after
// the relations.
function beforeRelation(reads: string, column: string, table: string, by: RelationColumn, rule: BlueprintPolicy): ToolFailure {
  const named = tablesNamedWithSchema(rule.data).find(({ tableKey }) => tableKey === 'ref_table');
  return {
    code: 'invalid-input',
    message: `${reads}, which relation ${by.relation} (${by.type}) adds to ${table}. The backend builds this rule with its table, before the relations, so the column does not exist yet.`,
    hint:
      `List ${column} in the fields of ${table} too, with "is_required": ${by.required} as the relation has it: the relation then links the column that is there.` +
      (named ? ` Or name ${named.name} by "ref_table" alone, with no "ref_schema": the backend builds such a rule after the relations.` : ''),
  };
}

/**
 * The first rule of a new table, or of a junction table, that reads a column the table does not have when the backend
 * builds the rule, as a failure, or null. The backend builds a rule of a table with the table, unless the rule names a
 * table by "ref_table" alone: then after the relations, which add their columns. It builds the rules of a junction table
 * before its link columns. A rule of a new table built with it may also name, by "ref_schema" and "ref_table", itself
 * or an earlier table of the blueprint, `others`, and join on a column of it a relation adds later. A column it cannot
 * tell the table lacks is no refusal.
 */
function ruleColumnProblem(
  where: string,
  table: string,
  rules: readonly BlueprintPolicy[],
  at: ColumnsAtBuild,
  others: (name: string) => ColumnsAtBuild | undefined = () => undefined,
): ToolFailure | null {
  for (const [index, rule] of rules.entries()) {
    const afterRelations = !at.junction && builtAfterRelations(rule);
    const reads = (column: string, of = '') => `${where}, rule ${index + 1} (${rule.$type}) reads the column "${column}"${of}`;
    for (const { column } of columnsReadByPolicies([tablePolicyFromBlueprint(rule)]).columns) {
      if (at.own.has(column) || (afterRelations && at.later.has(column))) continue;
      const by = at.later.get(column);
      if (by && at.junction) {
        return {
          code: 'invalid-input',
          message: `${reads(column)}, a link column of the junction table ${table}. The backend makes the junction table with the relation's nodes and rules, and adds its link columns after them, so the column does not exist yet.`,
          hint: junctionAsTable(table, at.junction),
        };
      }
      if (by) return beforeRelation(reads(column), column, table, by, rule);
      if (!at.whole || (afterRelations && !at.laterWhole)) continue;
      return {
        code: 'invalid-input',
        message: `${reads(column)}, which no field or node of ${table} adds${afterRelations ? ', and no relation of the blueprint' : ''}, so the backend cannot build the rule.`,
        hint: at.junction ? junctionAsTable(table, at.junction) : `Add ${column} to the fields of ${table}, or name a column it has.`,
      };
    }
    if (afterRelations || at.junction) continue;
    for (const { table: named, columns } of tableColumnsRead(rule.$type, (rule.data ?? {}) as Record<string, unknown>)) {
      const there = named.schema !== undefined && named.id === undefined && named.name !== undefined ? others(named.name) : undefined;
      const column = there && columns.find((each) => !there.own.has(each) && there.later.has(each));
      if (column) return beforeRelation(reads(column, ` of ${named.name}`), column, named.name, there.later.get(column), rule);
    }
  }
  return null;
}

const INHERIT = 'DataInheritFromParent';

/**
 * A DataInheritFromParent node of a new table, or of a junction table, whose build fails, as a failure, or null. The
 * backend builds the node with the table, before the relations: the node needs its link column ("parent_fk_field") among
 * the columns the table has then, and it finds the parent table from the link of that column, which only a relation
 * adds, after it, so on a new table it needs "parent_table".
 */
function inheritProblem(where: string, table: string, nodes: unknown, at: ColumnsAtBuild): ToolFailure | null {
  for (const node of Array.isArray(nodes) ? nodes : []) {
    if (!isObject(node) || node.$type !== INHERIT || !isObject(node.data) || typeof node.data.parent_fk_field !== 'string') continue;
    const link = node.data.parent_fk_field;
    const by = at.later.get(link);
    const parent = typeof node.data.parent_table === 'string' ? undefined : `"parent_table": "${by?.links ?? `<the table ${link} links to>`}"`;
    const missing = !at.own.has(link) && (by !== undefined || at.whole);
    let message: string;
    let fix: string;
    if (missing && at.junction) {
      message = by
        ? `${where}: ${INHERIT} reads its link column "${link}" when the backend makes the junction table ${table}, and the backend adds the link columns after the relation's nodes, so the build fails.`
        : `${where}: ${INHERIT} links by "parent_fk_field" "${link}", which no node of the relation adds to ${table}, so the build fails.`;
      fix = `${junctionAsTable(table, at.junction)}${parent ? ` Give ${INHERIT} ${parent}.` : ''}`;
    } else if (missing) {
      message = by
        ? `${where}: ${INHERIT} reads its link column "${link}" when the backend builds the table, and relation ${by.relation} (${by.type}) adds ${link} later, with the relations, so the build fails.`
        : `${where}: ${INHERIT} links by "parent_fk_field" "${link}", which no field or node of ${table} adds, so the build fails.`;
      fix = `List ${link} in the fields of ${table}${by ? ` too, with "is_required": ${by.required} as the relation has it` : ' and link it with a RelationBelongsTo'}${parent ? `, and give ${INHERIT} ${parent}` : ''}.`;
    } else if (parent) {
      message = `${where}: ${INHERIT} finds its parent table by the link of ${link}, and the backend adds that link with the relations, after the node, so the build fails without "parent_table".`;
      fix = `Give ${INHERIT} ${parent}.`;
    } else {
      continue;
    }
    return { code: 'invalid-input', message, hint: fix, calls: [suggest('describe_node_type', { type: INHERIT }, `See the parameters of ${INHERIT}`)] };
  }
  return null;
}

// The id the backend gives each name a rule may give by "ref_table" alone: MADE_HERE for a table the blueprint makes,
// else the id of the one table of that name.
function tableIds(definition: BlueprintDefinition, existing: ReadonlyArray<{ id: string; name: string }>): Map<string, string> {
  const once = existing.filter((table) => existing.filter((other) => other.name === table.name).length === 1);
  return new Map([...once.map((table) => [table.name, table.id] as const), ...[...madeNames(definition)].map((name) => [name, MADE_HERE] as const)]);
}

/**
 * The checks of a blueprint that need no backend: the node types of each table and junction table, each rule's shape
 * and data against its node (the columns of the other tables it reads included), the rules each entry sends
 * (`rulesToSend`), the registry's blueprint JSON Schema over what the backend would receive, and for each new table its
 * fields beside its nodes, the fields named by a name the backend does not store and the checks it cannot build; for
 * each new table and junction table, the Data nodes its rules need, a DataInheritFromParent node the build fails on and
 * the columns its rules read when the backend builds them; and rules that read each other into a loop PostgreSQL
 * refuses. It answers the definition with the rules of each entry as the backend creates them.
 */
function blueprintChecks(
  definition: BlueprintDefinition,
  context: { roles: readonly string[] | undefined; related: RelatedColumns; existing: ReadonlyArray<{ id: string; name: string }> },
): Result<BlueprintDefinition> {
  const nodes = tableNodeProblems([...definition.tables, ...newJunctions(definition).map(({ relation }) => ({ table_name: relation.junction_table_name, nodes: relation.nodes }))]);
  if (nodes) return { kind: 'failed', failure: nodes };
  const ids = tableIds(definition, context.existing);
  const sent = new Map<RuleEntry, BlueprintPolicy[]>();
  for (const { entry, label: where } of ruleEntries(definition)) {
    const policies = rulesOf(entry);
    // A rule list that is not a list of rules is the schema's to say.
    if (policies.length !== (Array.isArray(entry.policies) ? entry.policies.length : 0)) continue;
    const label = (index: number) => `${where}, rule ${index + 1} (${policies[index].$type})`;
    const rules = ruleProblems(policies.map((rule) => asBuilt(rule, ids)), { roles: context.roles, inBlueprint: true, withCheck: true, columnsOf: columnsOf(context.related) }, label);
    if (rules) return { kind: 'failed', failure: rules };
    const toSend = rulesToSend(policies, { defaultRole: 'authenticated', label });
    if (toSend.kind === 'failed') return toSend;
    sent.set(entry, toSend.value);
  }
  const checked = withRuleLists(definition, (policies, entry) => sent.get(entry) ?? policies);
  const problems = blueprintProblems(withRuleLists(checked, (policies) => policies.map((rule) => (isRule(rule) ? asBuilt(rule, ids) : rule))));
  if (problems.length) return { kind: 'failed', failure: invalidBlueprint(problems) };
  const { columns: byRelations, derived } = relationColumns(checked);
  const builtLater = (table: string) => ({ later: byRelations.get(table) ?? new Map<string, RelationColumn>(), laterWhole: !derived.has(table) });
  const neededProblem = (where: string, rules: readonly BlueprintPolicy[], columns: readonly string[]): ToolFailure | null => {
    const read = rules.map(tablePolicyFromBlueprint).flatMap((rule) => (rule.with_check ? [rule, { type: rule.with_check.type, data: rule.with_check.data ?? {} }] : [rule]));
    const needed = dataNodesForPolicies(read, new Set(columns));
    return needed.problems.length ? { code: 'invalid-input', message: `${where}: ${needed.problems.join(' ')}` } : null;
  };
  const readings: ReadingTable[] = [];
  const atBuild = new Map<string, ColumnsAtBuild>();
  for (const table of newTables(checked)) {
    const clash = fieldNodeClash(table) ?? renamedFieldNamed(table, checked) ?? checkConstraintProblem(table, checked);
    if (clash) return { kind: 'failed', failure: clash };
    const where = `Table "${table.table_name}"`;
    const added = fieldsAddedByNodes(table.nodes ?? []);
    const columns = [...(table.fields ?? []).map(({ name }) => name), ...added.fields.map(({ name }) => name)];
    const at: ColumnsAtBuild = { own: new Set(columns), whole: added.unknown.length === 0, ...builtLater(table.table_name) };
    atBuild.set(table.table_name, at);
    const problem =
      neededProblem(where, rulesOf(table), columns) ??
      inheritProblem(where, table.table_name, table.nodes, at) ??
      ruleColumnProblem(where, table.table_name, rulesOf(table), at, (name) => atBuild.get(name));
    if (problem) return { kind: 'failed', failure: problem };
    readings.push({ name: table.table_name, rules: rulesOf(table).map(readingRule) });
  }
  for (const { relation, index } of newJunctions(checked)) {
    const where = relationLabel(index);
    const added = fieldsAddedByNodes(relation.nodes ?? []);
    const links = [relation.source_field_name, relation.target_field_name];
    const at: ColumnsAtBuild = {
      own: new Set(added.fields.map(({ name }) => name)),
      whole: added.unknown.length === 0,
      ...builtLater(relation.junction_table_name),
      junction: { links, ends: [relation.source_table, relation.target_table] },
    };
    const columns = [...at.own, ...links.filter((link): link is string => typeof link === 'string')];
    const name = relation.junction_table_name;
    const problem = neededProblem(where, rulesOf(relation), columns) ?? inheritProblem(where, name, relation.nodes, at) ?? ruleColumnProblem(where, name, rulesOf(relation), at);
    if (problem) return { kind: 'failed', failure: problem };
    readings.push({ name, rules: rulesOf(relation).map(readingRule) });
  }
  // A rule of a new table or junction table reads the tables the blueprint makes, or tables that exist before it, whose
  // rules cannot read a new one, so a loop runs only through the tables it makes.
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

/**
 * The first rule of a table entry that names with a schema a table the backend makes after the rule, as a failure, or
 * null: a later table of the blueprint, or the junction table of one of its relations. The backend builds the tables in
 * the order of "tables", each with such a rule, and then the relations.
 */
function blueprintTableWithSchema(definition: BlueprintDefinition): ToolFailure | null {
  const junctions = new Set(newJunctions(definition).map(({ relation }) => relation.junction_table_name));
  for (const [at, table] of definition.tables.entries()) {
    const later = new Set(newTables({ ...definition, tables: definition.tables.slice(at + 1) }).map((each) => each.table_name));
    for (const [index, rule] of rulesOf(table).entries()) {
      const [named] = tablesNamedWithSchema(rule.data).filter(({ name }) => later.has(name) || junctions.has(name));
      if (!named) continue;
      const { name, idKey, schemaKey, tableKey } = named;
      const alone = `a rule that names a table of the blueprint by "${tableKey}" alone`;
      const reorder = junctions.has(name) || !table.table_name ? '' : `List ${name} before ${table.table_name} in "tables", or name it by "${tableKey}" alone. `;
      return {
        code: 'invalid-input',
        message:
          `Table "${table.table_name ?? 'of the module'}", rule ${index + 1} (${rule.$type}): "${schemaKey}" and "${tableKey}" name ${name}, ` +
          (junctions.has(name)
            ? `the junction table of a relation of this blueprint. The backend builds a rule that gives a schema with its table, before the relations make their junction tables, and ${alone} after them.`
            : `a later table of this blueprint. The backend builds a rule that gives a schema with its table, in the order of "tables", so before ${name} exists, and ${alone} once all of them do.`),
        hint: `${reorder}For another table named ${name}, give its "${idKey}".`,
        calls: [suggest('describe_policy_type', { type: rule.$type }, `Name ${name}, a table of this blueprint, by "${tableKey}" alone, with no "${schemaKey}"`)],
      };
    }
  }
  return null;
}

function invalidBlueprint(problems: readonly string[]): ToolFailure {
  return {
    code: 'invalid-input',
    message: `The blueprint is not valid: ${problems.join(' ')}`,
    hint: 'Fix each place the message names.',
  };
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
  const defaults = blueprintDefaultProblems(params.definition);
  if (defaults.length) return { kind: 'failed', failure: invalidBlueprint(defaults) };
  const expanded = expandBlueprintDefaults(params.definition as unknown as Record<string, unknown>) as unknown as BlueprintDefinition;
  const withSchema = blueprintTableWithSchema(expanded);
  if (withSchema) return { kind: 'failed', failure: withSchema };
  const allRules = (definition: BlueprintDefinition) => ruleEntries(definition).flatMap(({ entry }) => rulesOf(entry));
  const rules = allRules(expanded);
  const roles = await rolesFor(ready.value, rules);
  if (roles.kind === 'failed') return roles;
  const madeHere = madeNames(expanded);
  const alone = rules.flatMap((rule) => tablesNamedAlone(rule.data)).filter(({ name }) => !madeHere.has(name));
  const existingTables = alone.length ? await readTables(ready.value) : undefined;
  if (existingTables?.kind === 'failed') return existingTables;
  // The backend resolves a ref_table alone itself, by its name in the whole database, and builds such a rule after the
  // relations; so a name one table of the database has stays, and the backend cannot resolve the others.
  const once = await namedOnce(ready.value, new Set(alone.filter(({ idKey }) => idKey === 'ref_table_id').map(({ name }) => name)));
  if (once.kind === 'failed') return once;
  const keepsName = (named: TableNamedAlone) => named.idKey === 'ref_table_id' && once.value.has(named.name);
  const withIds = await withRulesChanged(expanded, (all, label) => withTableIds(ready.value, all, existingTables?.value ?? [], label, { made: madeHere, keepsName }));
  if (withIds.kind === 'failed') return withIds;
  const existing = await relatedColumns(ready.value, allRules(withIds.value), existingTables?.value);
  if (existing.kind === 'failed') return existing;
  const related = existing.value ? { ...existing.value, ...newTableColumns(expanded) } : undefined;
  const checked = blueprintChecks(withIds.value, { roles: roles.value, related, existing: existingTables?.value ?? [] });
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
// and the columns its nodes add (a new table has no rows), and the names the backend stores differently. The build
// makes each junction table with row security on.
function junctionPlan({ relation: { junction_table_name: name, grants, ...relation } }: ReturnType<typeof newJunctions>[number]): PlanTableAccess {
  const rules = rulesOf(relation);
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
    const linked = [...(relationColumns(definition).columns.get(table.table_name)?.keys() ?? [])];
    // The blueprint was refused before this when a rule reads a column the table will not have.
    const change = columnChange(table.table_name, [...(table.fields ?? []).map(({ name }) => name), ...linked].map((name) => ({ name })), table.nodes ?? [], rules);
    const columns = change.kind === 'ok' ? change.value : { added: [], reused: [], failsIfRows: [], fields: [], notes: [] };
    const own = (table.fields ?? []).map((field) => ({
      name: field.name,
      required: field.is_required === true,
      default: typeof field.default === 'object' ? field.default : toFieldDefault(field.default) ?? null,
      type: fieldTypeToTypeName(field.type),
    }));
    const rulesTurnRowSecurityOn = table.use_rls === false && rules.length > 0;
    const access = planTableAccess(table.table_name, undefined, {
      policies: [...rules, ...addedByBackend(policies, grants)],
      grants,
      rls_enabled: table.use_rls !== false || rules.length > 0,
      fields: [...own, ...columns.fields],
      ...(related ? { related } : {}),
    });
    const names = [renameNote('table', table.table_name), ...(table.fields ?? []).map((field) => renameNote('field', field.name))];
    const notes = [
      ...names.filter((note): note is string => note !== undefined),
      ...(rulesTurnRowSecurityOn ? ['The table gives "use_rls": false, but the backend turns row security on for a table that has rules, so the rules apply.'] : []),
      ...readOnlyNotes(policies, grants),
      ...columns.notes,
    ];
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

/** A table of an installed module the blueprint attached to: what it is, and the nodes, fields and rules it gave it. */
type AttachedTable = {
  /** The table in words, as the plan names it: its key in the module, then the module. */
  table: string;
  module: Record<string, unknown>;
  nodes: string[];
  fields: string[];
  policies: string[];
};

/** What a DataRealtime node of the blueprint asked the build to make, for a new table or a module's table. */
type RealtimeMade = BlueprintRealtime & { table: string };

const entryOf = (table: BlueprintTable): Record<string, unknown> => table as unknown as Record<string, unknown>;
const nodeTypes = (table: BlueprintTable): string[] =>
  ((table.nodes ?? []) as unknown[]).flatMap((node) => (typeof node === 'string' ? [node] : isObject(node) && typeof node.$type === 'string' ? [node.$type] : []));

// The tables of modules a blueprint changes: the one an entry attaches to, or each one its provisions name.
const attachedTables = (definition: BlueprintDefinition): AttachedTable[] =>
  definition.tables.flatMap((table): AttachedTable[] => {
    if (typeof table.table_name === 'string' || !isObject(table.module)) return [];
    const module = table.module as unknown as Record<string, unknown>;
    const words = blueprintTableWords(entryOf(table));
    const policies = (entry: RuleEntry) => [...new Set(rulesOf(entry).map((policy) => policy.$type))];
    const provisions = Object.entries(table.provisions ?? {});
    if (provisions.length === 0 || typeof module.table === 'string') {
      return [{ table: words, module, nodes: nodeTypes(table), fields: (table.fields ?? []).map((field) => field.name), policies: policies(table as RuleEntry) }];
    }
    return provisions.map(([key, provision]): AttachedTable => ({ table: `${key} of ${words}`, module, nodes: [], fields: [], policies: policies(provision as RuleEntry) }));
  });

// What each DataRealtime node of the blueprint made, with a new table under the name the backend stored.
const realtimeMade = (definition: BlueprintDefinition, stored: (name: string) => string): RealtimeMade[] => {
  const made = madeNames(definition);
  return blueprintRealtimes(definition as unknown as Record<string, unknown>).map((realtime) => {
    const name = made.has(realtime.table) ? stored(realtime.table) : realtime.table;
    if (name === realtime.table) return realtime;
    return { ...realtime, table: name, subscriberTable: realtime.subscriberTable === `${realtime.table}_subscriber` ? `${name}_subscriber` : realtime.subscriberTable };
  });
};

export type ProvisionBlueprintDetails = {
  /** The tables the build made: those of the blueprint, and the junction tables of its relations. */
  created: number;
  total: number;
  tables: ProvisionedTable[];
  junctionTables: JunctionTable[];
  /** The tables of installed modules the blueprint changed; they are not counted in `created`. */
  attached: AttachedTable[];
  /** What each DataRealtime node of the blueprint made: the realtime module when the database had none, a subscriber table and its triggers. */
  realtime: RealtimeMade[];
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
  const made = `Created ${details.created} table${details.created === 1 ? '' : 's'}`;
  const changed = `${details.created ? 'changed' : 'Changed'} ${details.attached.length} module table${details.attached.length === 1 ? '' : 's'}`;
  const lines = [`${details.attached.length === 0 ? made : details.created ? `${made} and ${changed}` : changed} from "${name}":`];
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
  for (const table of details.attached) {
    const parts = [
      ...(table.fields.length ? [`fields: ${table.fields.join(', ')}`] : []),
      ...(table.nodes.length ? [`nodes: ${table.nodes.join(', ')}`] : []),
      ...(table.policies.length ? [`policies: ${table.policies.map((policy) => policy.replace(/^Authz/, '')).join(', ')}`] : []),
    ];
    lines.push(`  - ${table.table}${parts.length ? ` (${parts.join('; ')})` : ''}`);
  }
  for (const realtime of details.realtime) lines.push(`  - realtime for ${realtime.table}: ${realtimeWords(realtime).join(', ')}`);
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
      attached: [],
      realtime: [],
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

      const relations = relationsOf(definition);
      const junctionTables = relations.flatMap((relation): JunctionTable[] =>
        manyToMany(relation) && relation.junction_table_name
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
        attached: attachedTables(definition),
        realtime: realtimeMade(definition, (name) => stored.get(tables[name]) ?? storedName(name) ?? name),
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
        attached: [],
        realtime: [],
        error: failure.message,
        constructionId: err instanceof BlueprintBuildError ? err.constructionId : null,
        findings: [],
      });
    }
  },
};
