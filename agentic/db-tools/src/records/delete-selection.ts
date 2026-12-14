// The rows a records delete removes, resolved once from the call's input as the person signed in to the app: the
// gate's precondition and the tool both use `deleteRecordsReady`, so the card and the delete cannot disagree.

import { type DeleteRecordsLink, type DeleteRecordsTable, listed, nearestName } from '@agentic-kit/harness';
import type { z } from 'zod';

import { DESCRIBE_SCHEMA, explainAccessCall, type Result } from '../failure';
import type { SchemaModel } from '../schema-model';
import { deleteEffects, effectLine, linksOf, MAX_DELETED_ROWS, readRows, sqlName } from './delete-effects';
import { findMetaTable, type RawField, type RawMetaTable } from './meta';
import { type AppReady, appReady, asColumns, columnOf, fieldNamed, fieldsOf, invalid, isRowRef, notAColumn, primaryKeyOf, type SeededIds, seededIds, seededValue, tableKey } from './rows';

export type DeleteTableInput = {
  table_name: string;
  rows?: Array<string | number>;
  where?: Record<string, unknown>;
  sample?: true;
  all?: true;
};

const SELECTORS = ['rows', 'where', 'sample', 'all'] as const;

/** Exactly one selector says which rows of a table go: the rule as a JSON Schema states it. */
export const ONE_SELECTOR = { oneOf: SELECTORS.map((selector) => ({ required: [selector] })) };

/** The check of `ONE_SELECTOR`, and of a where that names a column, for the input schema of a records delete. */
export function checkSelector(input: Pick<DeleteTableInput, (typeof SELECTORS)[number]>, ctx: z.RefinementCtx): void {
  const given = SELECTORS.filter((selector) => input[selector] !== undefined);
  if (given.length === 0) ctx.addIssue({ code: 'custom', message: 'it does not say which rows to delete: give one of rows, where, sample or all' });
  if (given.length > 1) ctx.addIssue({ code: 'custom', message: `it gives ${listed(given)}: give only one of rows, where, sample and all` });
  if (input.where && Object.keys(input.where).length === 0) {
    ctx.addIssue({ code: 'custom', message: 'names no column: give a column and the value its rows have, or use all for every row', path: ['where'] });
  }
}

export type DeleteSelection = { tables: DeleteRecordsTable[]; effects: string[]; links: DeleteRecordsLink[] };

export type DeleteRecordsReady = AppReady & {
  selection: DeleteSelection;
  /** A table the input names that has no rows to delete, one sentence each. */
  notes: string[];
};

/** A table an input names on the app API, under its SQL name, with its single-column key when it has one. */
export type Picked = { input: DeleteTableInput; table: RawMetaTable; name: string; key: RawField | undefined };

/** A picked table whose rows a key names, as a delete needs. */
type Keyed = Picked & { key: RawField };

const NUMBER_TYPES = new Set(['Int', 'Float']);

/** A key given as text or a number, as the API takes the key's type: undefined when a number type gets no number. */
function asKeyValue(value: unknown, key: RawField): unknown {
  if (!NUMBER_TYPES.has(key.type.gqlType)) return typeof value === 'number' ? String(value) : value;
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return undefined;
  return key.type.gqlType === 'Int' && !Number.isSafeInteger(number) ? undefined : number;
}

/**
 * The filter that selects the rows the input names by rows or where, undefined for every row, or why the input is
 * not valid; records delete and records list select rows with it.
 */
export function filterOf({ input, table, name, key }: Picked, seeded: SeededIds): Result<Record<string, unknown> | undefined> {
  if (input.rows) {
    if (!key) return invalid(`${name} has no single-column primary key, so rows can't name its rows: select them with where, by the values of their columns.`);
    const keys: unknown[] = [];
    for (const given of input.rows) {
      const value = seededValue(given, seeded);
      if (value === undefined) return invalid(`${name} names "${given}", but no sample row was seeded there: use the row's ${columnOf(key)}.`);
      const typed = asKeyValue(value, key);
      if (typed === undefined) return invalid(`${name} names the row "${given}", but its key ${columnOf(key)} is ${key.type.gqlType === 'Int' ? 'a whole number' : 'a number'}: give that number.`);
      keys.push(typed);
    }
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
  return { kind: 'ok', value: undefined };
}

/** The filter that selects the sample rows the build seeded in a table, null when none was seeded there. */
function sampleFilter({ input, name, key }: Keyed, seeded: SeededIds): Record<string, unknown> | null {
  const ids = (seeded.get(tableKey(name)) ?? seeded.get(tableKey(input.table_name)) ?? []).filter((id): id is string => Boolean(id));
  return ids.length ? { [key.name]: { in: ids } } : null;
}

const NONE_LEFT = {
  rows: (name: string) => `${name} has none of the rows given.`,
  where: (name: string) => `${name} has no rows that match.`,
  sample: (name: string) => `${name} has no sample rows left.`,
  all: (name: string) => `${name} has no rows.`,
};

const selectorOf = (input: DeleteTableInput) => SELECTORS.find((selector) => input[selector] !== undefined) ?? 'all';

const TEXT_SCALAR_TYPES = new Set([
  'String',
  'ConstructiveInternalTypeEmail',
  'ConstructiveInternalTypeUrl',
  'ConstructiveInternalTypeHostname',
  'ConstructiveInternalTypeOrigin',
  'ConstructiveInternalTypeAttachment',
]);

const READABLE_TYPES = new Set([
  ...TEXT_SCALAR_TYPES,
  'Int',
  'Float',
  'BigFloat',
  'BigInt',
  'Boolean',
  'Date',
  'Datetime',
]);

/** Up to three columns that tell rows apart on the card, text first; keys of other rows say nothing to a person. */
function readableFields(table: RawMetaTable, key: RawField): RawField[] {
  return fieldsOf(table)
    .filter((field) => field !== key && !field.type.isArray && READABLE_TYPES.has(field.type.gqlType) && !/Id$/.test(field.name))
    .sort((a, b) => Number(TEXT_SCALAR_TYPES.has(b.type.gqlType)) - Number(TEXT_SCALAR_TYPES.has(a.type.gqlType)))
    .slice(0, 3);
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

/** The table an input names on the app API, with the key its rows are named by. */
export function pickTable(tables: RawMetaTable[], input: DeleteTableInput): Result<Picked> {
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
  return { kind: 'ok', value: { input, table, name: sqlName(table), key: primaryKeyOf(table) } };
}

/** Every table the input names on the app API, once each, with a key the API deletes by. */
function pickTables(tables: RawMetaTable[], inputs: readonly DeleteTableInput[]): Result<Keyed[]> {
  const picked: Keyed[] = [];
  for (const input of inputs) {
    const pick = pickTable(tables, input);
    if (pick.kind === 'failed') return pick;
    const { table, name, key } = pick.value;
    if (!key) return { kind: 'failed', failure: { code: 'unsupported', message: `${name} has no single-column primary key, so its rows can't be named.` } };
    const twice = picked.find((other) => other.table === table);
    if (twice) return invalid(`The call names ${name} twice ("${twice.input.table_name}" and "${input.table_name}"): name each table once, with all its rows in one selection.`);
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
    picked.push({ ...pick.value, key });
  }
  return { kind: 'ok', value: picked };
}

/**
 * What a records delete checks before it deletes anything, and the exact rows it deletes: the project, an app sign-in, each table on the app's API with a key and a delete, the rows each selector
 * names that are there (no more than 500 in all), the order that deletes a row before the rows it points at, and
 * what the delete does to the rows it does not select.
 */
export async function deleteRecordsReady(params: { tables: DeleteTableInput[] }, cwd: string): Promise<Result<DeleteRecordsReady>> {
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
    const filter = pick.input.sample ? ({ kind: 'ok', value: sampleFilter(pick, seeded.value) } as const) : filterOf(pick, seeded.value);
    if (filter.kind === 'failed') return filter;
    const shown = [pick.key, ...readableFields(pick.table, pick.key)];
    const select = shown.map((field) => field.name);
    const read = filter.value === null
      ? ({ kind: 'ok', value: { total: 0, nodes: [] } } as const)
      : await readRows(ready.value, pick, filter.value, select, MAX_DELETED_ROWS + 1);
    if (read.kind === 'failed') return read;
    total += read.value.total;
    const keys = read.value.nodes.map((node) => node[pick.key.name]).filter((key): key is string | number => typeof key === 'string' || typeof key === 'number');
    if (keys.length === 0) {
      notes.push(NONE_LEFT[selectorOf(pick.input)](pick.name));
      continue;
    }
    const missing = new Set(pick.input.rows ?? []).size - keys.length;
    if (missing > 0) notes.push(`${missing} of the rows given for ${pick.name} ${missing === 1 ? 'is' : 'are'} not there, so the delete leaves ${missing === 1 ? 'it' : 'them'} out.`);
    const rows = read.value.nodes.slice(0, 5).map((node) => asColumns(node, shown));
    tables.push({ tableName: pick.name, keyName: columnOf(pick.key), keys, count: keys.length, rows });
  }
  if (total > MAX_DELETED_ROWS) {
    return invalid(`The call selects ${total} rows in all, more than the ${MAX_DELETED_ROWS} one call deletes: narrow it with rows or where, or delete the tables in several calls.`);
  }
  if (tables.length === 0) return { kind: 'failed', failure: { code: 'not-found', message: notes.join(' ') } };

  const found = await deleteEffects(ready.value, tables);
  if (found.kind === 'failed') return found;
  const { model, effects } = found.value;
  const ordered = childrenFirst(tables, model);
  const links = linksOf(ordered.map((table) => table.tableName), model);
  return { kind: 'ok', value: { ...ready.value, selection: { tables: ordered, effects: effects.map(effectLine), links }, notes } };
}
