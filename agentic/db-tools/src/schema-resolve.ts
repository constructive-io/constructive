import { listed, nearestName, type ToolFailure } from '@agentic-kit/harness';

import { type TableNamedAlone, withTableKeys } from './access';
import type { ProjectContext } from './context';
import { DESCRIBE_SCHEMA, failureFromError, failureFromErrors, type Result, ToolFailureError } from './failure';
import { normalizeType } from './schema-model/normalize';

export type ResolvedField = {
  id: string;
  name: string;
  tableId: string;
  /** Its type, normalised (`integer`, `email`, …), when the backend gave it. */
  type?: string;
  /** Set when it is a computed column. */
  generated?: true;
};

export type ResolvedUniqueConstraint = {
  id: string;
  fieldIds: string[];
};

export type ResolvedTable = {
  id: string;
  name: string;
  fields: ResolvedField[];
  uniqueConstraints: ResolvedUniqueConstraint[];
};

export type ResolvedSchema = {
  tables: ResolvedTable[];
};

export async function resolveSchema(context: ProjectContext): Promise<ResolvedSchema> {
  const { api, databaseId, schemaId } = context;

  const tablesResult = await api.table
    .findMany({
      select: { id: true, name: true },
      where: { databaseId: { equalTo: databaseId }, schemaId: { equalTo: schemaId } },
    })
    .execute();

  if (!tablesResult.ok) throw new ToolFailureError(failureFromErrors(tablesResult.errors, 'Failed to read tables'));

  const tableNodes = tablesResult.data.tables?.nodes ?? [];
  const tableIds = tableNodes.map((t) => t.id);

  const fieldsByTable = new Map<string, ResolvedField[]>();
  const constraintsByTable = new Map<string, ResolvedUniqueConstraint[]>();

  if (tableIds.length > 0) {
    const fieldsResult = await api.field
      .findMany({
        select: { id: true, name: true, tableId: true, type: true, generationType: true },
        where: { tableId: { in: tableIds } },
      })
      .execute();

    if (!fieldsResult.ok) throw new ToolFailureError(failureFromErrors(fieldsResult.errors, 'Failed to read fields'));

    for (const field of fieldsResult.data.fields?.nodes ?? []) {
      const list = fieldsByTable.get(field.tableId) ?? [];
      list.push({
        id: field.id,
        name: field.name,
        tableId: field.tableId,
        ...(field.type == null ? {} : { type: normalizeType(field.type) }),
        ...(field.generationType ? { generated: true as const } : {}),
      });
      fieldsByTable.set(field.tableId, list);
    }

    const constraintsResult = await api.uniqueConstraint
      .findMany({
        select: { id: true, tableId: true, fieldIds: true },
        where: { tableId: { in: tableIds } },
      })
      .execute();

    if (constraintsResult.ok) {
      for (const c of constraintsResult.data.uniqueConstraints?.nodes ?? []) {
        const list = constraintsByTable.get(c.tableId) ?? [];
        list.push({ id: c.id, fieldIds: Array.isArray(c.fieldIds) ? c.fieldIds : [] });
        constraintsByTable.set(c.tableId, list);
      }
    }
  }

  const tables: ResolvedTable[] = tableNodes.map((table) => ({
    id: table.id,
    name: table.name,
    fields: fieldsByTable.get(table.id) ?? [],
    uniqueConstraints: constraintsByTable.get(table.id) ?? [],
  }));

  return { tables };
}

/**
 * A name that is not found, and the stored form of it when one of `names` has
 * it: a person often asks for a table or field by the name they made it with.
 */
export function notFound(what: 'Table' | 'Field', name: string, message: string, names: readonly string[]): ToolFailure {
  const stored = renamed(name);
  if (stored !== undefined && names.includes(stored)) {
    return {
      code: 'not-found',
      message: `${message} The backend stores that name as "${stored}", and a ${what.toLowerCase()} of that name exists.`,
      hint: `Try again with the name "${stored}".`,
      calls: [DESCRIBE_SCHEMA],
    };
  }
  return { code: 'not-found', message, hint: `Check the ${what.toLowerCase()} names that exist, then retry.`, calls: [DESCRIBE_SCHEMA] };
}

export function resolveTable(schema: ResolvedSchema, tableName: string): ResolvedTable {
  const table = schema.tables.find((t) => t.name === tableName);
  if (!table) {
    const names = schema.tables.map((t) => t.name);
    throw new ToolFailureError(notFound('Table', tableName, `Table "${tableName}" not found in current schema.`, names));
  }
  return table;
}

export function resolveField(table: ResolvedTable, fieldName: string): ResolvedField {
  const field = table.fields.find((f) => f.name === fieldName);
  if (!field) {
    const names = table.fields.map((f) => f.name);
    throw new ToolFailureError(notFound('Field', fieldName, `Field "${fieldName}" not found in table "${table.name}".`, names));
  }
  return field;
}

export function findUniqueConstraintId(table: ResolvedTable, fieldId: string): string | undefined {
  return table.uniqueConstraints.find((c) => c.fieldIds.includes(fieldId))?.id;
}

// PostgreSQL's `FOR m IN SELECT regexp_matches(str, re, 'g') LOOP str = replace(str, from, to)`: the matches
// are found once in the input, and each replace changes every place the matched text is.
function replaceMatches(str: string, re: RegExp, change: (match: RegExpMatchArray) => [string, string]): string {
  let out = str;
  for (const match of str.matchAll(re)) {
    const [from, to] = change(match);
    out = out.split(from).join(to);
  }
  return out;
}

const lowerTail = (match: RegExpMatchArray): [string, string] => [match[1] + match[2], match[1] + match[2].toLowerCase()];

// inflection.pg_slugify(value, false), less unaccent: storedName answers only for ASCII.
function slugify(value: string): string {
  const caps = replaceMatches(replaceMatches(value, /([A-Z])([A-Z]+$)/g, lowerTail), /([A-Z])([A-Z]+)[A-Z][a-z]/g, lowerTail);
  return caps
    .replace(/[^\w\s-]/gi, '')
    .replace(/^ +| +$/g, '')
    .replace(/[-\s]+/g, '-')
    .replace(/-+/g, '_')
    .replace(/_+/g, '_');
}

/**
 * The name the backend stores for a new table or field named `name`, as it
 * rewrites every new name: a capital starts a word, separators become one
 * underscore, and a word of one letter joins its neighbour (`r2_rows_a` is
 * stored as `r2_rowsa`). Undefined for a
 * name with a character outside ASCII, which the backend strips of accents
 * first (unaccent), so this cannot say.
 */
export function storedName(name: string): string | undefined {
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(name)) return undefined;
  const words = slugify(name)
    .replace(/([A-Z])/g, '_$1')
    .toLowerCase()
    .replace(/^_/, '')
    .replace(/_+/g, '_')
    .replace(/([a-z])_$/i, '$1')
    .replace(/^_([a-z])/i, '$1');
  // inflection.no_single_underscores: at the start, at the end, then in the middle.
  const start = replaceMatches(words, /(^[a-z])(_)/g, (match) => [match[1] + match[2], match[1]]);
  const end = replaceMatches(start, /(_)([a-z]$)/g, (match) => [match[1] + match[2], match[2]]);
  const middle = replaceMatches(end, /(_)([a-z]_)/g, (match) => [match[1] + match[2], match[2]]);
  return [...middle].slice(0, 63).join('');
}

/** The name the backend stores for `name`, when it differs from it. */
export function renamed(name: string): string | undefined {
  const stored = storedName(name);
  return stored !== undefined && stored !== name ? stored : undefined;
}

/** What a plan says about a new table or field name the backend stores differently, or cannot say. */
export function renameNote(what: 'table' | 'field', name: string): string | undefined {
  if (storedName(name) === undefined) {
    return `The backend removes the accents of the ${what} name "${name}" before it stores it, so the stored name may differ; the result names it as stored.`;
  }
  const stored = renamed(name);
  return stored === undefined ? undefined : `The backend stores the ${what} name "${name}" as "${stored}".`;
}

/**
 * A not-found failure for each table a blueprint's relations name that
 * neither the blueprint makes nor the project database has, or null. An end
 * given as a module's table names no table here.
 */
export async function relationTablesMissing(
  context: ProjectContext,
  made: readonly string[],
  relations: ReadonlyArray<{ source_table?: string; source_schema?: string; target_table?: string; target_schema?: string }>,
  schemas: ReadonlyMap<string, string>,
): Promise<ToolFailure | null> {
  const named = relations.flatMap((relation) => [
    { name: relation.source_table, schema: relation.source_schema },
    { name: relation.target_table, schema: relation.target_schema },
  ]).filter((table): table is { name: string; schema: string | undefined } => typeof table.name === 'string');
  if (named.length === 0) return null;
  const key = (name: string, schemaId: string | undefined) => JSON.stringify([schemaId, name]);
  const normalize = (name: string) => storedName(name) ?? name;
  const created = new Set(made.map(normalize));
  const known = new Set<string>();
  const names = new Set<string>();
  try {
    const result = await context.api.table.findMany({ select: { name: true, schemaId: true }, where: { databaseId: { equalTo: context.databaseId } } }).execute();
    if (!result.ok) return failureFromErrors(result.errors, 'Failed to read the tables of the project database');
    for (const table of result.data.tables?.nodes ?? []) {
      names.add(table.name);
      known.add(key(table.name, table.schemaId));
    }
  } catch (err) {
    return failureFromError(err, 'Failed to read the tables of the project database');
  }
  const missing = [...new Set(named.filter(({ name, schema }) => {
    const stored = normalize(name);
    return !created.has(stored) && !(schema === undefined ? names.has(stored) : known.has(key(stored, schemas.get(schema))));
  })
    .map(({ name, schema }) => schema === undefined ? name : `${schema}.${name}`))];
  if (missing.length === 0) return null;
  return {
    code: 'not-found',
    message: missing.map((name) => `A relation of the blueprint names the table "${name}", which neither the blueprint makes nor the project database has.`).join(' '),
    hint: 'Add the table to the blueprint, or name a table that exists.',
    calls: [DESCRIBE_SCHEMA],
  };
}

/** The stored names of the tables of `ids`, read back from the control plane. */
export async function storedTableNames(context: ProjectContext, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const result = await context.api.table.findMany({ select: { id: true, name: true }, where: { id: { in: ids } } }).execute();
  return new Map(result.ok ? (result.data.tables?.nodes ?? []).map((table) => [table.id, table.name]) : []);
}

/** The schemas of the project database by name: the default one of the project (app_public) and any other. */
export async function readSchemas(context: ProjectContext): Promise<{ kind: 'ok'; value: Map<string, string> } | { kind: 'failed'; failure: ToolFailure }> {
  try {
    const result = await context.api.schema.findMany({ select: { id: true, name: true }, where: { databaseId: { equalTo: context.databaseId } } }).execute();
    if (!result.ok) return { kind: 'failed', failure: failureFromErrors(result.errors, 'Failed to read the schemas of the project database') };
    return { kind: 'ok', value: new Map((result.data.schemas?.nodes ?? []).map((schema) => [schema.name, schema.id])) };
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the schemas of the project database') };
  }
}

// The keys of a rule's data that name the schema of another table the rule reads.
const RULE_SCHEMA_KEYS = new Set(['ref_schema', 'obj_schema', 'owned_schema', 'sprt_schema', 'shares_schema', 'files_schema']);

// Each schema name in a rule's data, at any depth, changed by `change`.
function mapRuleSchemas(value: unknown, change: (name: string, path: string) => string, path = ''): unknown {
  const at = (key: string | number) => (path ? `${path}.${key}` : String(key));
  if (Array.isArray(value)) return value.map((item, index) => mapRuleSchemas(item, change, at(index)));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, RULE_SCHEMA_KEYS.has(key) && typeof inner === 'string' ? change(inner, at(key)) : mapRuleSchemas(inner, change, at(key))]),
  );
}

/**
 * The rules with each schema they name as the backend checks it. A rule that reads another table names its schema,
 * and the backend takes only the physical name of a schema of the project database (pool-...-app-public), so a
 * logical name (app_public) becomes its physical one. A name that is neither is refused, with the logical names.
 * The schemas are read only when a rule names one.
 */
export async function withPhysicalSchemas<T extends { $type: string; data?: unknown; with_check?: { $type: string; data?: unknown } | null }>(
  context: ProjectContext,
  rules: readonly T[],
  label: (index: number) => string,
): Promise<Result<T[]>> {
  const named: string[] = [];
  for (const rule of rules) {
    mapRuleSchemas(rule.data, (name) => (named.push(name), name));
    if (rule.with_check?.data !== undefined) mapRuleSchemas(rule.with_check.data, (name) => (named.push(name), name));
  }
  if (named.length === 0) return { kind: 'ok', value: [...rules] };
  let schemas: Array<{ name: string; schemaName: string }>;
  try {
    const result = await context.api.schema.findMany({ select: { name: true, schemaName: true }, where: { databaseId: { equalTo: context.databaseId } } }).execute();
    if (!result.ok) return { kind: 'failed', failure: failureFromErrors(result.errors, 'Failed to read the schemas of the project database') };
    schemas = result.data.schemas?.nodes ?? [];
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the schemas of the project database') };
  }
  const physical = new Map(schemas.flatMap((schema) => [[schema.name, schema.schemaName], [schema.schemaName, schema.schemaName]]));
  const problems: Array<{ index: number; path: string; message: string }> = [];
  const rewrite = (data: unknown, index: number, prefix: string) =>
    mapRuleSchemas(data, (name, path) => {
      const found = physical.get(name);
      const fullPath = prefix ? `${prefix}.${path}` : path;
      if (found === undefined) problems.push({ index, path: fullPath, message: `${fullPath} is "${name}", which is not a schema of this database.` });
      return found ?? name;
    });
  const value = rules.map((rule, index) => ({
    ...rule,
    ...(rule.data !== undefined ? { data: rewrite(rule.data, index, '') } : {}),
    ...(rule.with_check && rule.with_check.data !== undefined
      ? { with_check: { ...rule.with_check, data: rewrite(rule.with_check.data, index, 'with_check') } }
      : {}),
  }));
  if (problems.length === 0) return { kind: 'ok', value };
  return {
    kind: 'failed',
    failure: {
      code: 'invalid-input',
      message: problems.map((problem) => `${label(problem.index)}: ${problem.message}`).join(' '),
      hint: `Name the schema of the table the rule reads. The schemas of this database are ${schemas.map((schema) => `"${schema.name}"`).join(', ')}; the app's own tables are in "app_public".`,
      context: { problems: problems.map(({ index, path, message }) => ({ rule: index + 1, path, code: 'unknown-schema', message })) },
    },
  };
}

/** The names among `names` that one table of the project database has, in any schema: the ones the backend resolves by the name alone. */
export async function namedOnce(context: ProjectContext, names: ReadonlySet<string>): Promise<Result<Set<string>>> {
  if (names.size === 0) return { kind: 'ok', value: new Set() };
  try {
    const result = await context.api.table.findMany({ select: { name: true }, where: { databaseId: { equalTo: context.databaseId }, name: { in: [...names] } } }).execute();
    if (!result.ok) return { kind: 'failed', failure: failureFromErrors(result.errors, 'Failed to read the tables of the project database') };
    const found = (result.data.tables?.nodes ?? []).map((table) => table.name);
    return { kind: 'ok', value: new Set(found.filter((name) => found.indexOf(name) === found.lastIndexOf(name))) };
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the tables of the project database') };
  }
}

/**
 * The rules with the id of each table they name by its name alone (see `withTableKeys`): the one table of that name
 * among `tables`. The backend then writes the table's schema and name beside the id. A name in `made`, a table the
 * blueprint makes, stays as it is: the backend resolves it once it has made the blueprint's tables; so does a name
 * `keepsName` takes once it names one table. A name no table has, or that several have, is refused, with the tables
 * there are or the schema of each.
 */
export async function withTableIds<T extends { $type: string; data?: unknown; with_check?: { $type: string; data?: unknown } | null }>(
  context: ProjectContext,
  rules: readonly T[],
  tables: ReadonlyArray<{ id: string; name: string; schemaId: string }>,
  label: (index: number) => string,
  { made = new Set(), keepsName = () => false }: { made?: ReadonlySet<string>; keepsName?: (named: TableNamedAlone) => boolean } = {},
): Promise<Result<T[]>> {
  const unresolved: Array<{ index: number; named: TableNamedAlone; matches: typeof tables }> = [];
  const resolveKeys = (data: unknown, index: number, prefix: string) =>
    withTableKeys(data, (named) => {
      if (made.has(named.name)) return undefined;
      const matches = tables.filter((table) => table.name === named.name);
      if (matches.length === 1) return keepsName(named) ? undefined : { [named.idKey]: matches[0].id };
      unresolved.push({ index, named: prefix ? { ...named, path: `${prefix}.${named.path}` } : named, matches });
      return undefined;
    });
  const value = rules.map((rule, index) => ({
    ...rule,
    ...(rule.data !== undefined ? { data: resolveKeys(rule.data, index, '') } : {}),
    ...(rule.with_check && rule.with_check.data !== undefined
      ? { with_check: { ...rule.with_check, data: resolveKeys(rule.with_check.data, index, 'with_check') } }
      : {}),
  }));
  if (unresolved.length === 0) return { kind: 'ok', value };
  const schemas = await readSchemas(context);
  if (schemas.kind === 'failed') return schemas;
  const schemaOf = new Map([...schemas.value].map(([name, id]) => [id, name]));
  const where = (schemaId: string) => schemaOf.get(schemaId) ?? 'another schema';
  const places = [
    ...tables.map((table) => ({ name: table.name, place: where(table.schemaId) })),
    ...[...made].map((name) => ({ name, place: 'this blueprint' })),
  ];
  const problems = unresolved.map(({ index, named, matches }) => {
    const meant = matches.length ? undefined : places.find(({ name }) => name === nearestName(named.name, places.map((each) => each.name)));
    const message = matches.length
      ? `${named.path} is "${named.name}", and ${matches.length} tables have that name: ${listed(matches.map((table) => `one in ${where(table.schemaId)}`))}. ` +
        `Add "${named.schemaKey}" with the schema of the one the rule reads.`
      : `${named.path} is "${named.name}", and no table has that name${meant ? `; did you mean "${meant.name}", in ${meant.place}?` : '.'}`;
    return { rule: index + 1, path: named.path, code: matches.length ? 'ambiguous-table' : 'unknown-table', message: `${label(index)}: ${message}` };
  });
  const byPlace = [...new Set(places.map(({ place }) => place))].map(
    (place) => `${listed(places.filter((each) => each.place === place).map(({ name }) => `"${name}"`))} in ${place}`,
  );
  const unknown = problems.some((problem) => problem.code === 'unknown-table');
  // A list of every table helps only while it is short; the schema lists them all.
  const hint = places.length <= 12 ? `Name a table there is: ${byPlace.join('; ')}.` : `Name one of the ${places.length} tables there are; the schema lists them.`;
  return {
    kind: 'failed',
    failure: {
      code: 'invalid-input',
      message: problems.map((problem) => problem.message).join(' '),
      ...(unknown ? { hint, calls: [DESCRIBE_SCHEMA] } : {}),
      context: { problems },
    },
  };
}

/** A not-found failure for each schema a blueprint names that the project database does not have, or null. */
export function schemasMissing(named: readonly string[], schemas: ReadonlyMap<string, string>): ToolFailure | null {
  const missing = [...new Set(named)].filter((name) => !schemas.has(name));
  if (missing.length === 0) return null;
  return {
    code: 'not-found',
    message: `The blueprint names the schema${missing.length === 1 ? '' : 's'} ${missing.map((name) => `"${name}"`).join(', ')}, which the project database does not have; it has ${[...schemas.keys()].map((name) => `"${name}"`).join(', ')}.`,
    hint: 'Name a schema the project database has, or leave the schema out for the default one.',
  };
}

/**
 * A `name-taken` failure for the tables of `tables` that their schema already has (the project's own, app_public,
 * when a table names none; `schemas` maps the others' names to ids), or null when none does.
 */
export async function tablesTaken(
  context: ProjectContext,
  tables: ReadonlyArray<{ name: string; schema?: string }>,
  schemas: ReadonlyMap<string, string> = new Map(),
): Promise<ToolFailure | null> {
  const bySchema = new Map<string, string[]>();
  for (const { name, schema } of tables) {
    const schemaId = schema === undefined ? context.schemaId : schemas.get(schema);
    if (schemaId !== undefined) bySchema.set(schemaId, [...(bySchema.get(schemaId) ?? []), name]);
  }
  const taken: string[] = [];
  for (const [schemaId, names] of bySchema) {
    try {
      const result = await context.api.table
        .findMany({ select: { name: true }, where: { databaseId: { equalTo: context.databaseId }, schemaId: { equalTo: schemaId } } })
        .execute();
      if (!result.ok) return failureFromErrors(result.errors, 'Failed to read the tables of the project database');
      const existing = new Set((result.data.tables?.nodes ?? []).map((table) => table.name));
      taken.push(...names.filter((name) => existing.has(storedName(name) ?? name)));
    } catch (err) {
      return failureFromError(err, 'Failed to read the tables of the project database');
    }
  }
  const names = [...new Set(taken)];
  if (names.length === 0) return null;
  const listed = names.map((name) => (renamed(name) ? `"${renamed(name)}", which is how the backend stores "${name}"` : `"${name}"`)).join(', ');
  return {
    code: 'name-taken',
    message: `The project database already has ${names.length === 1 ? 'a table' : 'tables'} named ${listed}.`,
    hint: 'Choose another table name, or change the table that exists instead of creating it.',
    calls: [DESCRIBE_SCHEMA],
  };
}
