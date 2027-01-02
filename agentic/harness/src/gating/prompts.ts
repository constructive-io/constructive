import { plural } from '../tools/tool';
import type { ConfirmPreview, ConfirmPreviewField, ConfirmPreviewTable, ConfirmPrompt, PlanTableAccess, PlanTarget } from './preview';
import { databaseWords, newTableFieldLines, planAccessLines, rowLines } from './preview';

// A default as the input gives it: SQL text, or a constant number or boolean; undefined for none (null removes one).
function defaultOf(input: Record<string, unknown> | undefined): string | undefined {
  const value = input?.default_value;
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined;
}

function str(input: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = input?.[key];
  return typeof value === 'string' ? value : undefined;
}

function recordRows(input: Record<string, unknown> | undefined): Record<string, unknown>[] {
  const records = input?.records;
  if (!Array.isArray(records)) return [];
  return records.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
}

function obj(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}

function arr(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(obj).filter((v): v is Record<string, unknown> => !!v) : [];
}

// The type of a blueprint field as SQL writes it: a name, or { name, schema, args, array_dimensions, range }.
function fieldTypeWords(type: unknown): string {
  if (typeof type === 'string') return type;
  const given = obj(type);
  const name = str(given, 'name');
  if (!given || !name) return '?';
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  const args = list(given.args);
  const range = list(given.range);
  const dims = typeof given.array_dimensions === 'number' && given.array_dimensions > 0 ? '[]'.repeat(given.array_dimensions) : '';
  return `${str(given, 'schema') ? `${str(given, 'schema')}.` : ''}${name}${range.length ? ` ${range.join(' to ')}` : ''}${args.length ? `(${args.join(', ')})` : ''}${dims}`;
}

function previewField(raw: Record<string, unknown>): ConfirmPreviewField {
  return {
    name: typeof raw.name === 'string' ? raw.name : '?',
    type: fieldTypeWords(raw.type),
    isRequired: raw.is_required === true,
    defaultValue: typeof raw.default === 'string' || typeof raw.default === 'number' || typeof raw.default === 'boolean' ? String(raw.default) : null,
    ...(typeof raw.min === 'number' ? { min: raw.min } : {}),
    ...(typeof raw.max === 'number' ? { max: raw.max } : {}),
    ...(typeof raw.regexp === 'string' ? { regexp: raw.regexp } : {}),
  };
}

const policyType = (policy: Record<string, unknown>, key: string): string | null =>
  typeof policy[key] === 'string' ? (policy[key] as string) : null;


const under = (lines: string[]): string[] => lines.map((line) => (line ? `    ${line}` : line));
const tableLabel = (table: string, schema?: string) => schema ? `${table} (schema ${schema})` : table;

// The entries of a blueprint's "tables": one that gives a table_name makes a table, and one that gives a module
// attaches to a table an installed module made.
const blueprintEntries = (input: Record<string, unknown> | undefined): Record<string, unknown>[] => arr(obj(input?.definition)?.tables);
const attaches = (table: Record<string, unknown>): boolean => typeof table.table_name !== 'string' && !!obj(table.module);

/** The table an entry of a blueprint is about, in words: the name it gives, or the module's table it attaches to. */
export function blueprintTableWords(table: Record<string, unknown>): string {
  if (typeof table.table_name === 'string') return table.table_name;
  const ref = obj(table.module);
  if (!ref) return '?';
  const place = [...(str(ref, 'scope') ? [`scope ${str(ref, 'scope')}`] : []), ...(str(ref, 'prefix') ? [`prefix ${str(ref, 'prefix')}`] : [])];
  const module = `the ${str(ref, 'type') ?? '?'} module${place.length ? ` (${place.join(', ')})` : ''}`;
  return str(ref, 'table') ? `${str(ref, 'table')} of ${module}` : module;
}

/**
 * The tables of a module an entry of a blueprint changes, each as an entry of its own: the entry itself when it names
 * the table, else one per key of its provisions, with what that key gives. Empty for an entry that makes a table.
 */
export function blueprintModuleTables(table: Record<string, unknown>): Record<string, unknown>[] {
  const ref = obj(table.module);
  if (typeof table.table_name === 'string' || !ref) return [];
  const provisions = Object.entries(obj(table.provisions) ?? {});
  if (str(ref, 'table') || provisions.length === 0) return [table];
  return provisions.map(([key, provision]) => ({ ...(obj(provision) ?? {}), module: { ...ref, table: key } }));
}

/** What a DataRealtime node makes beside the realtime module: its subscriber table, by the name it gives, and one trigger per operation. */
export type BlueprintRealtime = { subscriberTable: string | null; operations: string[] };

const REALTIME_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE'];

/** What each DataRealtime node of an entry of a blueprint makes. */
export function blueprintRealtime(table: Record<string, unknown>): BlueprintRealtime[] {
  return (Array.isArray(table.nodes) ? table.nodes : []).filter((entry) => nodeName(entry) === 'DataRealtime').map((node) => {
    const data = obj(obj(node)?.data);
    const operations = Array.isArray(data?.operations) ? data.operations.filter((op): op is string => typeof op === 'string') : REALTIME_OPERATIONS;
    const named = str(data, 'subscriber_table_name') || undefined;
    return { subscriberTable: named ?? (typeof table.table_name === 'string' ? `${table.table_name}_subscriber` : null), operations };
  });
}

// The junction table a many-to-many relation makes, as an entry of "tables": its name and the nodes of the relation.
const junctionEntry = (relation: Record<string, unknown>): Record<string, unknown> =>
  relation.$type === 'RelationManyToMany' && relation.junction_table_id == null && typeof relation.junction_table_name === 'string'
    ? { table_name: relation.junction_table_name, nodes: relation.nodes }
    : {};

/**
 * What each DataRealtime node of a blueprint makes, under the name of its table: the nodes of a new table, of a table
 * of a module (the entry's own or those of its provisions) and of a new junction table.
 */
export function blueprintRealtimes(definition: Record<string, unknown> | undefined): Array<BlueprintRealtime & { table: string }> {
  const entries = [
    ...arr(definition?.tables).flatMap((table) => (typeof table.table_name === 'string' ? [table] : blueprintModuleTables(table))),
    ...arr(definition?.relations).map(junctionEntry),
  ];
  return entries.flatMap((entry) => blueprintRealtime(entry).map((realtime) => ({ table: blueprintTableWords(entry), ...realtime })));
}

/** What a DataRealtime node makes, as the parts of a sentence. */
export function realtimeWords({ subscriberTable, operations }: BlueprintRealtime): string[] {
  return [
    'the realtime module, unless the database has it',
    subscriberTable ? `the subscriber table ${subscriberTable}` : 'a subscriber table',
    ...(operations.length ? [`${plural(operations.length, 'trigger')} (${operations.join(', ')})`] : []),
  ];
}

function realtimeLines(table: Record<string, unknown>): string[] {
  return blueprintRealtime(table).flatMap((realtime) => realtimeWords(realtime).map((words) => `+ realtime  ${words}`));
}

function blueprintTitle(input: Record<string, unknown> | undefined): string {
  const entries = blueprintEntries(input);
  const attached = entries.filter(attaches);
  const made = entries.length - attached.length;
  if (attached.length === 0) return made === 1 ? `Add table ${blueprintTableWords(entries[0])}` : `Add ${plural(made, 'table')}`;
  const change = attached.length === 1 ? `change ${blueprintTableWords(attached[0])}` : `change ${plural(attached.length, 'module table')}`;
  return made === 0 ? `C${change.slice(1)}` : `Add ${plural(made, 'table')} and ${change}`;
}

function blueprintTables(input: Record<string, unknown> | undefined): ConfirmPreviewTable[] {
  const relations = arr(obj(input?.definition)?.relations);
  return blueprintEntries(input).filter((table) => !attaches(table)).map((table) => {
    const tableName = typeof table.table_name === 'string' ? table.table_name : '?';
    return {
      name: tableName,
      fields: arr(table.fields).map(previewField),
      policies: arr(table.policies)
        .map((policy) => policyType(policy, '$type'))
        .filter((p): p is string => !!p),
      relationCount: relations.filter((r) => r.source_table === tableName).length,
    };
  });
}

// The rule and grant lines the gate resolved for one table; without them, the rule types the input names.
function accessOf(found: PlanTableAccess | undefined, policies: Record<string, unknown>[]): string[] {
  if (found) return planAccessLines(found);
  return policies.map((policy) => `rule  ${policyType(policy, '$type') ?? '?'}`);
}

// What an entry gives a table of a module: fields, nodes, what realtime makes, rules and grants. The rules a key of
// provisions gives become the whole set of its table, and so do its grants; those of an entry that names the table are added.
function moduleTableLines(entry: Record<string, unknown>, replaces: boolean): string[] {
  const fields = arr(entry.fields);
  const grants = (Array.isArray(entry.grants) ? entry.grants : []).length;
  // Only a list with something in it replaces: an empty one installs nothing and leaves what the module installed.
  const replaced = [...(arr(entry.policies).length ? ['rules'] : []), ...(grants ? ['grants'] : [])];
  return [
    ...(fields.length ? newTableFieldLines(fields.map(previewField), undefined).map((line) => `+ ${line}`) : []),
    ...nodeLines(entry),
    ...realtimeLines(entry),
    ...accessOf(undefined, arr(entry.policies)),
    ...(grants ? [`+ ${plural(grants, 'grant')}`] : []),
    ...(replaces && replaced.length ? [`the ${replaced.join(' and ')} given replace those the module installed`] : []),
  ];
}

function blueprintMessage(input: Record<string, unknown> | undefined, access: PlanTableAccess[] | undefined): string {
  const definition = obj(input?.definition);
  const tables = arr(definition?.tables).flatMap((table) => {
    if (attaches(table)) {
      const own = blueprintModuleTables(table);
      // An entry with provisions names the module, and each key of the provisions one of its tables.
      return own.length === 1 && own[0] === table
        ? [`~ ${blueprintTableWords(table)}`, ...under(moduleTableLines(table, false)), ...under(countedLines(table))]
        : [`~ ${blueprintTableWords(table)}`, ...under(own.flatMap((entry) => [`~ ${str(obj(entry.module), 'table')}`, ...under(moduleTableLines(entry, true))]))];
    }
    const name = typeof table.table_name === 'string' ? table.table_name : '?';
    const schema = str(table, 'schema_name');
    const found = access?.find((entry) => entry.table === name && entry.schema === schema);
    return [
      `+ ${tableLabel(name, schema)}`,
      ...under(newTableFieldLines(arr(table.fields).map(previewField), found)),
      ...under(nodeLines(table)),
      ...under(realtimeLines(table)),
      ...under(accessOf(found, arr(table.policies))),
      ...under(countedLines(table)),
    ];
  });
  const links = arr(definition?.relations).map((relation) => {
    const field = str(relation, 'field_name');
    // The column of a RelationHasMany is on its target table; the column of every other relation is on its source.
    const onTarget = relation.$type === 'RelationHasMany';
    const end = (table: unknown, holds: boolean) => `${String(table ?? '?')}${field && holds ? `.${field}` : ''}`;
    return [
      `+ link  ${end(relation.source_table, !onTarget)} -> ${end(relation.target_table, onTarget)}${relationKind(relation)}`,
      ...under(realtimeLines(junctionEntry(relation))),
      ...under(junctionAccess(relation, access)),
    ];
  }).flat();
  return [...tables, ...links, ...countedLines(definition)].join('\n');
}

// The rule and grant lines of the junction table a many-to-many relation makes, when the gate resolved them.
function junctionAccess(relation: Record<string, unknown> | undefined, access: PlanTableAccess[] | undefined): string[] {
  const name = str(relation, 'junction_table_name');
  const found = name ? access?.find((entry) => entry.table === name) : undefined;
  return found ? planAccessLines(found) : [];
}

function accessMessage(tableName: string, access: PlanTableAccess[] | undefined, policies: Record<string, unknown>[]): string {
  const lines = accessOf(access?.find((entry) => entry.table === tableName), policies);
  const unchanged = lines.every((line) => line.startsWith('= '));
  return [`${unchanged ? '=' : '~'} ${tableName}${unchanged ? '  no change' : ''}`, ...under(lines)].join('\n');
}

function fieldChanges(input: Record<string, unknown> | undefined): string[] {
  const changes: string[] = [];
  const newName = str(input, 'new_name');
  if (newName) changes.push(`rename -> ${newName}`);
  if (typeof input?.is_required === 'boolean') changes.push(input.is_required ? 'required' : 'optional');
  if (input && 'default_value' in input) {
    const value = defaultOf(input);
    changes.push(value === undefined ? 'no default' : `default -> ${value}`);
  }
  if (typeof input?.is_unique === 'boolean') changes.push(input.is_unique ? 'unique' : 'not unique');
  return changes;
}

function templateChanges(input: Record<string, unknown> | undefined): string[] {
  const patch = obj(input?.patch) ?? {};
  const changes: string[] = [];
  if (typeof patch.displayName === 'string') changes.push(`rename -> ${patch.displayName}`);
  if (typeof patch.description === 'string') changes.push('new description');
  if (Array.isArray(patch.categories)) changes.push(`categories -> ${patch.categories.join(', ') || 'none'}`);
  if (Array.isArray(patch.tags)) changes.push(`tags -> ${patch.tags.join(', ') || 'none'}`);
  if (patch.visibility === 'public') changes.push('public: every account can see and apply it');
  if (patch.visibility === 'private') changes.push('private to this account');
  return changes;
}

const UNDONE = '! This cannot be undone.';

const DELETE_ACTIONS: Record<string, string> = { c: 'cascade', r: 'restrict', n: 'set null', d: 'set default', a: 'no action' };
const onDelete = (value: unknown): string => `on delete ${DELETE_ACTIONS[typeof value === 'string' ? value : 'a'] ?? String(value)}`;

// The parts of a blueprint, of a table or of the whole definition, that a plan counts: name, singular, plural.
const COUNTED: ReadonlyArray<[string, string, string]> = [
  ['indexes', 'index', 'indexes'],
  ['unique_constraints', 'unique constraint', 'unique constraints'],
  ['check_constraints', 'check constraint', 'check constraints'],
  ['full_text_searches', 'full-text search', 'full-text searches'],
  ['entity_types', 'entity type', 'entity types'],
  ['achievements', 'achievement', 'achievements'],
  ['namespaces', 'namespace', 'namespaces'],
  ['functions', 'function', 'functions'],
  ['agents', 'agent', 'agents'],
];

function countedLines(part: Record<string, unknown> | undefined): string[] {
  const lines = COUNTED.flatMap(([key, one, many]) => {
    const items = part?.[key];
    return Array.isArray(items) && items.length ? [`+ ${items.length} ${items.length === 1 ? one : many}`] : [];
  });
  return [...lines, ...(obj(part?.storage) ? ['+ storage'] : [])];
}

const nodeName = (node: unknown): string | undefined => (typeof node === 'string' ? node : str(obj(node), '$type'));

function nodeLines(table: Record<string, unknown>): string[] {
  const names = (Array.isArray(table.nodes) ? table.nodes : []).map(nodeName).filter((name): name is string => !!name);
  return names.length ? [`nodes  ${names.join(', ')}`] : [];
}

function relationKind(relation: Record<string, unknown>): string {
  const facts = [
    ...(str(relation, '$type') ? [str(relation, '$type') as string] : []),
    ...('delete_action' in relation ? [onDelete(relation.delete_action)] : []),
    ...(relation.is_required === true ? ['required'] : []),
  ];
  return facts.length ? `  (${facts.join(', ')})` : '';
}

function entityTypeOptions(input: Record<string, unknown> | undefined): string[] {
  const modules = ['invites', 'profiles', 'limits', 'levels', 'storage'];
  const options = [
    ...(str(input, 'prefix') ? [`prefix ${str(input, 'prefix')}`] : []),
    ...(str(input, 'parent_entity') ? [`under ${str(input, 'parent_entity')}`] : []),
    ...(typeof input?.is_visible === 'boolean' ? [input.is_visible ? 'visible' : 'hidden'] : []),
  ];
  const on = modules.filter((name) => input?.[`has_${name}`] === true);
  const off = modules.filter((name) => input?.[`has_${name}`] === false);
  if (on.length) options.push(`with ${on.join(', ')}`);
  if (off.length) options.push(`without ${off.join(', ')}`);
  return [...(options.length ? [options.join(', ')] : []), ...(str(input, 'description') ? [`description: ${str(input, 'description')}`] : [])];
}

/**
 * What a person reads before a call changes something: what it acts on
 * (`target`, as the gate resolved it), and what the call does as a change
 * list, and nothing it does not do. A call that creates or changes the access
 * of a table states it from `access`: one line per rule, marked against the
 * rules now.
 */
export function buildConfirmPrompt(
  toolName: string,
  input: Record<string, unknown> | undefined,
  resolved: { target: PlanTarget; access?: PlanTableAccess[]; notes?: string[]; preview?: ConfirmPreview },
): ConfirmPrompt {
  const call = describeCall(toolName, input, resolved.access, resolved.target, resolved.preview);
  const notes = resolved.notes ?? [];
  return {
    ...call,
    message: [call.message, ...notes.map((note) => `Note: ${note}`)].join('\n'),
    target: resolved.target,
    ...(resolved.access?.length ? { access: resolved.access } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

function describeCall(
  toolName: string,
  input: Record<string, unknown> | undefined,
  access: PlanTableAccess[] | undefined,
  target: PlanTarget,
  resolvedPreview: ConfirmPreview | undefined,
): Omit<ConfirmPrompt, 'target'> {
  switch (toolName) {
  case 'provision_database': {
    const name = str(input, 'database_name') ?? '?';
    return {
      title: `Create database ${name}`,
      message: [`+ database  ${name}`, `+ binding   this directory uses ${name}`].join('\n'),
    };
  }
  case 'replace_database': {
    const name = str(input, 'database_name') ?? '?';
    const replaces = target.kind === 'account' && target.replaces ? databaseWords(target.replaces) : undefined;
    return {
      title: 'Replace the database of this directory',
      message: [
        `+ database  ${name} (empty)`,
        `~ binding   ${replaces ? `${replaces} -> ${name}` : `this directory uses ${name}`}`,
        `= ${replaces ?? 'The database it uses now'} keeps its data. This directory stops using it.`,
      ].join('\n'),
    };
  }
  case 'provision_blueprint': {
    const tables = blueprintTables(input);
    return {
      title: blueprintTitle(input),
      message: blueprintMessage(input, access),
      preview: tables.length > 0 ? { kind: 'blueprint', tables } : undefined,
    };
  }
  case 'add_relation': {
    const source = str(input, 'source_table') ?? '?';
    const linked = str(input, 'target_table') ?? '?';
    const message = str(input, 'relation_type') === 'many_to_many'
      ? [`+ ${str(input, 'junction_table_name') ?? '?'}  links ${source} <-> ${linked}`, ...under(junctionAccess(input, access))].join('\n')
      : `+ ${source}.${str(input, 'field_name') ?? '?'}  -> ${linked}  ${onDelete(input?.delete_action)}${input?.is_required === true ? '  required' : ''}`;
    return { title: `Link ${source} to ${linked}`, message };
  }
  case 'delete_table': {
    const table = str(input, 'table_name') ?? '?';
    return { title: `Delete table ${table}`, message: [`- ${table}  the table and all its rows`, UNDONE].join('\n') };
  }
  case 'create_field': {
    const tableName = str(input, 'table_name') ?? '?';
    const fieldName = str(input, 'field_name') ?? '?';
    const field = { name: fieldName, type: str(input, 'type') ?? '?', isRequired: input?.is_required === true, defaultValue: defaultOf(input) ?? null };
    const facts = [field.type, ...(field.isRequired ? ['required'] : []), ...(field.defaultValue === null ? [] : [`default ${field.defaultValue}`]), ...(input?.is_unique === true ? ['unique'] : [])];
    return {
      title: `Add field ${tableName}.${fieldName}`,
      message: `+ ${tableName}.${fieldName}  ${facts.join('  ')}`,
      preview: { kind: 'field', tableName, field },
    };
  }
  case 'update_field': {
    const name = `${str(input, 'table_name') ?? '?'}.${str(input, 'field_name') ?? '?'}`;
    return { title: `Change field ${name}`, message: `~ ${name}  ${fieldChanges(input).join('; ')}` };
  }
  case 'retype_field': {
    const name = `${str(input, 'table_name') ?? '?'}.${str(input, 'field_name') ?? '?'}`;
    return {
      title: `Change the type of ${name}`,
      message: [`~ ${name}  -> ${str(input, 'type') ?? '?'}`, '! A value that does not convert fails the change or is lost.'].join('\n'),
    };
  }
  case 'delete_field': {
    const name = `${str(input, 'table_name') ?? '?'}.${str(input, 'field_name') ?? '?'}`;
    return { title: `Delete field ${name}`, message: [`- ${name}  the field and its data`, UNDONE].join('\n') };
  }
  case 'add_policies': {
    const tableName = str(input, 'table_name') ?? '?';
    const given = arr(input?.policies);
    const policies = given.map((policy) => policyType(policy, '$type')).filter((p): p is string => !!p);
    return {
      title: `Add ${plural(given.length, 'rule')} to ${tableName}`,
      message: accessMessage(tableName, access, given),
      preview: policies.length > 0 ? { kind: 'policies', tableName, policies } : undefined,
    };
  }
  case 'set_access': {
    const tableName = str(input, 'table_name') ?? '?';
    return { title: `Replace the rules of ${tableName}`, message: accessMessage(tableName, access, arr(input?.policies)) };
  }
  case 'apply_template': {
    const name = str(input, 'templateName') ?? '?';
    const lines = access?.flatMap((table) => [`+ ${tableLabel(table.table, table.schema)}`, ...under(planAccessLines(table))]);
    const blueprint = str(input, 'nameOverride') ? [`+ blueprint ${str(input, 'nameOverride')}  from template ${name}`] : [];
    return { title: `Apply template ${name}`, message: [...blueprint, ...(lines?.length ? lines : [`+ the tables of template ${name}`])].join('\n') };
  }
  case 'create_template': {
    const source = str(input, 'blueprintName');
    const name = str(input, 'displayName') ?? '?';
    const categories = Array.isArray(input?.categories) ? input.categories.filter((item): item is string => typeof item === 'string') : [];
    return {
      title: `Save template ${name}`,
      message: [
        `+ template ${name}  from ${source ? `blueprint ${source}` : 'the latest blueprint of this project'}; private until made public`,
        ...under([...(str(input, 'description') ? [`description: ${str(input, 'description')}`] : []), ...(categories.length ? [`categories: ${categories.join(', ')}`] : [])]),
      ].join('\n'),
    };
  }
  case 'update_template': {
    const name = str(input, 'templateName') ?? '?';
    return { title: `Change template ${name}`, message: `~ ${name}  ${templateChanges(input).join('; ') || 'nothing'}` };
  }
  case 'delete_template': {
    const name = str(input, 'templateName') ?? '?';
    return { title: `Delete template ${name}`, message: [`- template ${name}`, UNDONE].join('\n') };
  }
  case 'add_records':
  case 'update_records': {
    const rows = recordRows(input);
    const tableName = str(input, 'table_name') ?? '?';
    const count = plural(rows.length, 'row');
    const [title, line] = toolName === 'add_records' ? [`Add ${count} to`, `+ ${count} into`] : [`Change ${count} in`, `~ ${count} in`];
    return {
      title: `${title} ${tableName}`,
      message: [`${line} ${tableName}`, ...under(rows.length ? rowLines(rows) : [])].join('\n'),
      preview: rows.length > 0 ? { kind: 'records', tableName, rows } : undefined,
    };
  }
  case 'delete_records': {
    const preview = resolvedPreview?.kind === 'delete-records' ? resolvedPreview : { kind: 'delete-records' as const, tables: [], effects: [], links: [] };
    const { tables, effects } = preview;
    const count = plural(tables.reduce((sum, table) => sum + table.count, 0), 'row');
    return {
      title: tables.length === 1 ? `Delete ${count} from ${tables[0].tableName}` : `Delete ${count} from ${plural(tables.length, 'table')}`,
      message: [
        ...tables.flatMap((table) => [`- ${plural(table.count, 'row')} from ${table.tableName}`, ...under(table.rows.length ? rowLines(table.rows, table.count) : [])]),
        ...effects.map((effect) => `! ${effect}`),
        UNDONE,
      ].join('\n'),
      preview,
    };
  }
  case 'create_entity_type': {
    const name = str(input, 'name') ?? '?';
    return {
      title: `Create entity type ${name}`,
      message: [`+ entity type ${name}  a table for its rows, and tables for who belongs to each one`, ...under(entityTypeOptions(input))].join('\n'),
    };
  }
  case 'delete_entity_type': {
    const id = str(input, 'entity_type_id') ?? '?';
    return {
      title: `Delete entity type ${id}`,
      message: [`- entity type ${id}  its registration only`, '= Its table and rows stay.'].join('\n'),
    };
  }
  case 'create_api_key': {
    const keyName = str(input, 'key_name') ?? '?';
    const entityIds = Array.isArray(input?.entity_ids) ? input.entity_ids.length : 0;
    const scope = entityIds > 0 ? `scoped to ${entityIds} entit${entityIds === 1 ? 'y' : 'ies'}` : 'unscoped: it acts as your signed-in app user';
    return {
      title: `Create API key ${keyName}`,
      message: [
        `+ API key ${keyName}  ${scope}${input?.read_only === true ? ', read-only' : ''}`,
        '! You may need to give your password. The key goes to .env and is shown to you once, never to the agent.',
      ].join('\n'),
    };
  }
  case 'run_codegen':
    return { title: 'Generate the app SDK', message: '~ packages/app/src/graphql/sdk  generated again from the database' };
  default:
    return { title: `Run ${toolName}`, message: `Run the tool "${toolName}".` };
  }
}
