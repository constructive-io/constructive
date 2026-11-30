// The rows a records delete removes, resolved once from the call's input as the person signed in to the app: the
// gate's precondition and the tool both use `deleteRecordsReady`, so the card and the delete cannot disagree.

import { type DeleteRecordsTable, listed, nearestName } from '@agentic-kit/harness';
import { buildSelect, toCamelCasePlural } from '@constructive-io/graphql-query/generators';

import { DESCRIBE_SCHEMA, explainAccessCall, failureFromError, failureFromErrors, type Result } from '../failure';
import { type ModelForeignKey, readSchemaModel, type SchemaModel } from '../schema-model';
import { cleanTable, findMetaTable, type RawField, type RawMetaTable } from './meta';
import {
  type AppReady,
  appReady,
  fieldNamed,
  fieldsOf,
  invalid,
  isRowRef,
  isSuspended,
  notAColumn,
  primaryKeyOf,
  type SeededIds,
  seededIds,
  seededValue,
  tableKey,
  UNAVAILABLE,
} from './rows';

/** The most rows one call deletes, over all its tables. */
export const MAX_DELETED_ROWS = 500;

export type DeleteTableInput = {
  table_name: string;
  rows?: Array<string | number>;
  where?: Record<string, unknown>;
  sample?: true;
  all?: true;
};

const SELECTORS = ['rows', 'where', 'sample', 'all'] as const;

export type DeleteSelection = { tables: DeleteRecordsTable[]; effects: string[] };

export type DeleteRecordsReady = AppReady & {
  selection: DeleteSelection;
  /** A table the input names that has no rows to delete, one sentence each. */
  notes: string[];
};

/** The SQL name of an app table, as the person and the schema model name it. */
export const sqlName = (table: RawMetaTable): string => table.tableName ?? table.name;

type Picked = { input: DeleteTableInput; table: RawMetaTable; name: string; key: RawField };

/** The filter that selects the rows the input names, null when it names none, or why the input is not valid. */
function filterOf({ input, table, name, key }: Picked, seeded: SeededIds): Result<Record<string, unknown> | undefined | null> {
  if (input.rows) {
    const keys = input.rows.map((value) => seededValue(value, seeded));
    const missing = input.rows.find((_, index) => keys[index] === undefined);
    if (missing !== undefined) return invalid(`${name} names "${missing}", but no sample row was seeded there: use the row's ${key.columnName ?? key.name}.`);
    return { kind: 'ok', value: { [key.name]: { in: keys } } };
  }
  if (input.where) {
    const unknown = notAColumn(table, name, Object.keys(input.where));
    if (unknown) return invalid(`The where of ${name} names ${unknown}`);
    const filter: Record<string, unknown> = {};
    for (const [column, given] of Object.entries(input.where)) {
      const value = seededValue(given, seeded);
      if (value === undefined) return invalid(`The where of ${name} names "${given}", but no sample row was seeded there: use the row's id.`);
      filter[fieldNamed(table, column)!.name] = value === null ? { isNull: true } : { equalTo: value };
    }
    return { kind: 'ok', value: filter };
  }
  if (input.sample) {
    const ids = (seeded.get(tableKey(name)) ?? seeded.get(tableKey(input.table_name)) ?? []).filter((id): id is string => Boolean(id));
    return { kind: 'ok', value: ids.length ? { [key.name]: { in: ids } } : null };
  }
  return { kind: 'ok', value: undefined };
}

const NONE_LEFT = {
  rows: (name: string) => `${name} has none of the rows given.`,
  where: (name: string) => `${name} has no rows that match.`,
  sample: (name: string) => `${name} has no sample rows left.`,
  all: (name: string) => `${name} has no rows.`,
};

const selectorOf = (input: DeleteTableInput) => SELECTORS.find((selector) => input[selector] !== undefined) ?? 'all';

const READABLE_TYPES = new Set(['String', 'Int', 'Float', 'BigFloat', 'BigInt', 'Boolean', 'Date', 'Datetime']);

/** Up to three columns that tell rows apart on the card, text first; keys of other rows say nothing to a person. */
function readableFields(table: RawMetaTable, key: RawField): RawField[] {
  return fieldsOf(table)
    .filter((field) => field !== key && !field.type.isArray && READABLE_TYPES.has(field.type.gqlType) && !/Id$/.test(field.name))
    .sort((a, b) => Number(b.type.gqlType === 'String') - Number(a.type.gqlType === 'String'))
    .slice(0, 3);
}

type Read = { total: number; nodes: Record<string, unknown>[] };

type Connection = { totalCount?: number | null; nodes?: (Record<string, unknown> | null)[] };

/** The rows the filter selects, up to one more than a call deletes, with the key and the readable columns. */
async function readRows(ready: AppReady, { name, key, table }: Picked, filter: Record<string, unknown> | undefined): Promise<Result<Read>> {
  const clean = cleanTable(table);
  const select = [key.name, ...readableFields(table, key).map((field) => field.name)];
  const first = MAX_DELETED_ROWS + 1;
  const variables = { first, ...(filter ? { where: filter } : {}) };
  const query = buildSelect(clean, ready.tables.map(cleanTable), { ...variables, fieldSelection: { select } }).toString();
  const action = `Failed to read the rows of ${name}`;
  try {
    const result = await ready.adapter.execute<Record<string, Connection | null>>(query, variables);
    if (!result.ok) {
      const failure = isSuspended(result.errors)
        ? { code: 'database-unavailable' as const, message: `${UNAVAILABLE} No rows were deleted.` }
        : failureFromErrors(result.errors, action, { rows: { table: name } });
      return { kind: 'failed', failure };
    }
    const connection = result.data?.[toCamelCasePlural(clean.name, clean)];
    const nodes = (connection?.nodes ?? []).filter((node): node is Record<string, unknown> => Boolean(node));
    return { kind: 'ok', value: { total: connection?.totalCount ?? nodes.length, nodes } };
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, action) };
  }
}

/** The tables in an order that deletes a row before the rows it points at: each table before the listed tables it points at. */
function childrenFirst<T extends { tableName: string }>(tables: readonly T[], model: SchemaModel): T[] {
  const pointsAt = new Map(model.tables.map((table) => [table.name, new Set(table.foreignKeys.map((fk) => fk.targetTable))]));
  const left = [...tables];
  const ordered: T[] = [];
  while (left.length > 0) {
    const pointedAt = (table: T) => left.some((other) => other !== table && pointsAt.get(other.tableName)?.has(table.tableName));
    // A cycle leaves no table that nothing points at, so the rest keep the order of the input.
    const next = left.find((table) => !pointedAt(table)) ?? left[0];
    ordered.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return ordered;
}

type Effect = 'cascade' | 'set_null' | 'restrict';

const EFFECTS: Partial<Record<ModelForeignKey['onDelete'], Effect>> = { cascade: 'cascade', set_null: 'set_null', restrict: 'restrict', no_action: 'restrict' };

const effectLine = (parent: string, child: string, effect: Effect, columns: readonly string[]): string =>
  effect === 'cascade'
    ? `Deleting ${parent} also deletes the ${child} rows that point at them.`
    : effect === 'set_null'
      ? `Deleting ${parent} clears ${listed(columns)} on the ${child} rows that point at them.`
      : `A ${parent} row that a ${child} row points at can't be deleted while that row is there.`;

/**
 * What deleting the rows does to rows of the tables the call does not list, from their foreign keys: one line for
 * each table, kind of effect and table it points at. A search chunk table the backend keeps is left out, because its
 * rows always go with their parent row.
 */
function effectsOf(names: readonly string[], model: SchemaModel, chunkTableIds: ReadonlySet<string>): string[] {
  const named = new Set(names);
  const children = model.tables.filter((table) => !named.has(table.name) && !chunkTableIds.has(table.id));
  const effects = new Map<string, { parent: string; child: string; effect: Effect; columns: Set<string> }>();
  for (const parent of names) {
    for (const child of children) {
      for (const fk of child.foreignKeys.filter((key) => key.targetTable === parent)) {
        const effect = EFFECTS[fk.onDelete];
        if (!effect) continue;
        const key = JSON.stringify([parent, child.name, effect]);
        const found = effects.get(key) ?? { parent, child: child.name, effect, columns: new Set<string>() };
        fk.columns.forEach((column) => found.columns.add(column));
        effects.set(key, found);
      }
    }
  }
  return [...effects.values()].map(({ parent, child, effect, columns }) => effectLine(parent, child, effect, [...columns]));
}

/** The ids of the search chunk tables the backend keeps for the database's tables (`embedding_chunks`). */
async function chunkTableIds({ api, databaseId }: AppReady['context']): Promise<Set<string>> {
  const data = await api.embeddingChunk
    .findMany({ select: { chunksTableId: true }, where: { databaseId: { equalTo: databaseId } } })
    .unwrap();
  return new Set((data.embeddingChunks?.nodes ?? []).flatMap((node) => (node?.chunksTableId ? [node.chunksTableId] : [])));
}

/** Every table the input names on the app API, once each, with a key the API deletes by. */
function pickTables(tables: RawMetaTable[], inputs: readonly DeleteTableInput[]): Result<Picked[]> {
  const picked: Picked[] = [];
  for (const input of inputs) {
    const table = findMetaTable(tables, input.table_name);
    if (!table) {
      const nearest = nearestName(input.table_name, tables.map(sqlName));
      return {
        kind: 'failed',
        failure: {
          code: 'not-found',
          message: `Table "${input.table_name}" was not found in the app database${nearest ? `: use "${nearest}".` : '.'}`,
          hint: 'Check the table names that exist, then retry.',
          calls: [DESCRIBE_SCHEMA],
        },
      };
    }
    const name = sqlName(table);
    const twice = picked.find((other) => other.table === table);
    if (twice) return invalid(`The call names ${name} twice ("${twice.input.table_name}" and "${input.table_name}"): name each table once, with all its rows in one selection.`);
    const key = primaryKeyOf(table);
    if (!key) return { kind: 'failed', failure: { code: 'unsupported', message: `${name} has no single-column primary key, so its rows can't be named.` } };
    if (!table.query?.delete) {
      return {
        kind: 'failed',
        failure: {
          code: 'unsupported',
          message: `The app API can't delete ${name} rows.`,
          hint: 'The rules of the table may let no one delete rows: read them to see who they let delete.',
          calls: [explainAccessCall(name)],
        },
      };
    }
    picked.push({ input, table, name, key });
  }
  return { kind: 'ok', value: picked };
}

/**
 * What a records delete checks before it deletes anything, and the exact rows it deletes: one selector for each
 * table, the project, an app sign-in, each table on the app's API with a key and a delete, the rows each selector
 * names that are there (no more than 500 in all), the order that deletes a row before the rows it points at, and
 * what the delete does to rows of other tables.
 */
export async function deleteRecordsReady(params: { tables: DeleteTableInput[] }, cwd: string): Promise<Result<DeleteRecordsReady>> {
  for (const input of params.tables) {
    const given = SELECTORS.filter((selector) => input[selector] !== undefined);
    if (given.length === 0) return invalid(`Nothing says which rows of ${input.table_name} to delete: give one of rows, where, sample or all.`);
    if (given.length > 1) return invalid(`${input.table_name} gives ${listed(given)}: give only one of rows, where, sample and all.`);
    if (input.where && Object.keys(input.where).length === 0) {
      return invalid(`The where of ${input.table_name} names no column: give a column and the value its rows have, or use all for every row.`);
    }
  }
  const ready = await appReady(cwd, 'deleted');
  if (ready.kind === 'failed') return ready;
  const picked = pickTables(ready.value.tables, params.tables);
  if (picked.kind === 'failed') return picked;

  const needsSeeded = params.tables.some((input) => input.sample || input.rows?.some(isRowRef) || Object.values(input.where ?? {}).some(isRowRef));
  const seeded = needsSeeded ? await seededIds(cwd) : ({ kind: 'ok', value: new Map() } as const);
  if (seeded.kind === 'failed') return seeded;

  const tables: DeleteRecordsTable[] = [];
  const notes: string[] = [];
  let total = 0;
  for (const pick of picked.value) {
    const filter = filterOf(pick, seeded.value);
    if (filter.kind === 'failed') return filter;
    const read = filter.value === null ? ({ kind: 'ok', value: { total: 0, nodes: [] } } as const) : await readRows(ready.value, pick, filter.value);
    if (read.kind === 'failed') return read;
    total += read.value.total;
    const keys = read.value.nodes.map((node) => node[pick.key.name]).filter((key): key is string | number => typeof key === 'string' || typeof key === 'number');
    if (keys.length === 0) {
      notes.push(NONE_LEFT[selectorOf(pick.input)](pick.name));
      continue;
    }
    const missing = new Set(pick.input.rows ?? []).size - keys.length;
    if (missing > 0) notes.push(`${missing} of the rows given for ${pick.name} ${missing === 1 ? 'is' : 'are'} not there, so the delete leaves ${missing === 1 ? 'it' : 'them'} out.`);
    tables.push({ tableName: pick.name, keyName: pick.key.name, keys, count: keys.length, rows: read.value.nodes.slice(0, 5) });
  }
  if (total > MAX_DELETED_ROWS) {
    return invalid(`The call selects ${total} rows in all, more than the ${MAX_DELETED_ROWS} one call deletes: narrow it with rows or where, or delete the tables in several calls.`);
  }
  if (tables.length === 0) return { kind: 'failed', failure: { code: 'not-found', message: notes.join(' ') } };

  let model: SchemaModel;
  let chunks: Set<string>;
  try {
    [model, chunks] = await Promise.all([readSchemaModel(ready.value.context), chunkTableIds(ready.value.context)]);
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the foreign keys of the project database') };
  }
  const ordered = childrenFirst(tables, model);
  const effects = effectsOf(ordered.map((table) => table.tableName), model, chunks);
  return { kind: 'ok', value: { ...ready.value, selection: { tables: ordered, effects }, notes } };
}
