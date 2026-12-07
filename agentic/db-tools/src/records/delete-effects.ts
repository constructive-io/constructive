// What a records delete does to rows it does not select, counted on the app API as the person signed in to the app:
// the rows that point at the deleted rows, by the foreign keys the schema model reads.

import { type DeleteRecordsLink, listed } from '@agentic-kit/harness';
import type { OrderByItem } from '@constructive-io/graphql-query';
import { buildSelect, toCamelCasePlural, toOrderByEnumValue } from '@constructive-io/graphql-query/generators';

import { failureFromError, failureFromErrors, type Result } from '../failure';
import { type ModelForeignKey, readSchemaModel, type SchemaModel } from '../schema-model';
import { cleanTable, type RawField, type RawMetaTable } from './meta';
import { type AppReady, columnOf, fieldNamed, isSuspended, primaryKeyOf, UNAVAILABLE } from './rows';

/** The most rows one call deletes, over all its tables, and the most rows its effects read. */
export const MAX_DELETED_ROWS = 500;

/** The SQL name of an app table, as the person and the schema model name it. */
export const sqlName = (table: RawMetaTable): string => table.tableName ?? table.name;

type Connection = { totalCount?: number | null; nodes?: (Record<string, unknown> | null)[] };

export type Read = { total: number; nodes: Record<string, unknown>[] };

/**
 * The first rows the filter selects, with the given fields, and how many it selects in all; in `orderBy` order when
 * given. `done` ends the message of a suspended database: what the call did not do.
 */
export async function readRows(
  ready: AppReady,
  { name, table }: { name: string; table: RawMetaTable },
  filter: Record<string, unknown> | undefined,
  select: string[],
  first: number,
  { orderBy, done = 'deleted' }: { orderBy?: OrderByItem[]; done?: string } = {},
): Promise<Result<Read>> {
  const clean = cleanTable(table);
  const order = orderBy?.map(({ field, direction }) => toOrderByEnumValue(field, direction));
  const variables = { first, ...(order ? { orderBy: order } : {}), ...(filter ? { where: filter } : {}) };
  const query = buildSelect(clean, ready.tables.map(cleanTable), { ...variables, orderBy, fieldSelection: { select } }).toString();
  const action = `Failed to read the rows of ${name}`;
  try {
    const result = await ready.adapter.execute<Record<string, Connection | null>>(query, variables);
    if (!result.ok) {
      const failure = isSuspended(result.errors)
        ? { code: 'database-unavailable' as const, message: `${UNAVAILABLE} No rows were ${done}.` }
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

export type Effect = 'cascade' | 'set_null' | 'set_default' | 'restrict';

const EFFECTS: Record<ModelForeignKey['onDelete'], Effect> = {
  cascade: 'cascade',
  set_null: 'set_null',
  set_default: 'set_default',
  restrict: 'restrict',
  no_action: 'restrict',
};

/**
 * Rows of `child` that point at rows of `parent` the delete removes and that the delete does not select: what happens
 * to them, by which columns, how many there are, and how many of the parent rows they point at. `upTo` is set when
 * there were more than the read could take: then the count is at most that many. `unfollowed` is set when the rows go
 * and other rows point at them, but `child` has no single-column key to follow them by. `uncounted` is set when the
 * rows cannot be read on the app API, or the values the key points at cannot be read from the deleted rows.
 */
export type DeleteEffect = {
  parent: string;
  child: string;
  effect: Effect;
  columns: string[];
  rows: number;
  parents: number;
  upTo?: number;
  unfollowed?: true;
  uncounted?: true;
};

export const rowsOf = (effect: DeleteEffect): string => {
  const count = effect.upTo ?? effect.rows;
  return `${effect.upTo ? 'up to ' : ''}${count} ${effect.child} row${count === 1 ? '' : 's'}`;
};

const one = (effect: DeleteEffect) => !effect.upTo && effect.rows === 1;

/** "points" for one row, "point" for more. */
export const pointOf = (effect: DeleteEffect): string => (one(effect) ? 'points' : 'point');

/** One plain line for the card. */
export function effectLine(effect: DeleteEffect): string {
  if (effect.uncounted) return `Deleting ${effect.parent} may also change the ${effect.child} rows that point at them (not counted).`;
  const point = pointOf(effect);
  switch (effect.effect) {
  case 'cascade': {
    const further = effect.unfollowed ? ', and the rows that point at those go too, not counted' : '';
    return `Also deletes ${rowsOf(effect)} that ${point} at the ${effect.parent} you delete${further}.`;
  }
  case 'set_null':
    return `Clears ${listed(effect.columns)} on ${rowsOf(effect)} that ${point} at the ${effect.parent} you delete.`;
  case 'set_default': {
    const defaults = effect.columns.length === 1 ? 'its default' : 'their defaults';
    return `Sets ${listed(effect.columns)} to ${defaults} on ${rowsOf(effect)} that ${point} at the ${effect.parent} you delete.`;
  }
  case 'restrict': {
    const parents = effect.upTo ? `Some ${effect.parent} rows` : `${effect.parents} ${effect.parent} row${effect.parents === 1 ? '' : 's'}`;
    return `${parents} can't be deleted while ${rowsOf(effect)} ${point} at ${effect.parents === 1 && !effect.upTo ? 'it' : 'them'}.`;
  }
  }
}

/** The foreign keys between the tables a delete names, one for each child, parent and effect, for the card to warn with. */
export function linksOf(names: readonly string[], model: SchemaModel): DeleteRecordsLink[] {
  const named = new Set(names);
  const links = new Map<string, DeleteRecordsLink>();
  for (const child of model.tables.filter((table) => named.has(table.name))) {
    for (const fk of child.foreignKeys) {
      const effect = EFFECTS[fk.onDelete];
      if (fk.targetTable === child.name || !named.has(fk.targetTable)) continue;
      // A set-default key loses its link the way a set-null key does, which is what the card warns about.
      const link = effect === 'set_default' ? 'set_null' : effect;
      links.set(JSON.stringify([fk.targetTable, child.name, link]), { parent: fk.targetTable, child: child.name, effect: link });
    }
  }
  return [...links.values()];
}

/** Every table whose rows point at rows of `table`, directly or through other tables. */
function pointingAt(table: string, model: SchemaModel): Set<string> {
  const reached = new Set<string>();
  const queue = [table];
  while (queue.length > 0) {
    const parent = queue.shift()!;
    for (const child of model.tables.filter((other) => other.foreignKeys.some((fk) => fk.targetTable === parent))) {
      if (reached.has(child.name)) continue;
      reached.add(child.name);
      queue.push(child.name);
    }
  }
  return reached;
}

/**
 * The tables an effect may change that it does not count: its own table when its rows were not counted, and when its
 * rows go and were not all followed, every table whose rows point at them.
 */
export function tablesNotChecked(effect: DeleteEffect, model: SchemaModel): string[] {
  const own = effect.uncounted ? [effect.child] : [];
  const further: Iterable<string> = effect.effect === 'cascade' && (effect.uncounted || effect.upTo || effect.unfollowed) ? pointingAt(effect.child, model) : [];
  return [...new Set([...own, ...further])];
}

/** The ids of the search chunk tables the backend keeps for the database's tables (`embedding_chunks`). */
async function chunkTableIds({ api, databaseId }: AppReady['context']): Promise<Set<string>> {
  const data = await api.embeddingChunk
    .findMany({ select: { chunksTableId: true }, where: { databaseId: { equalTo: databaseId } } })
    .unwrap();
  return new Set((data.embeddingChunks?.nodes ?? []).flatMap((node) => (node?.chunksTableId ? [node.chunksTableId] : [])));
}

type Key = string | number;

const isKey = (value: unknown): value is Key => typeof value === 'string' || typeof value === 'number';

/**
 * The child field the key sets, and the values it has on the rows that point at the deleted parent rows: their keys,
 * or for a key on another unique column, that column read from them. Null when the key cannot be read that way.
 */
async function linkValues(
  ready: AppReady,
  parent: { name: string; table: RawMetaTable; key: RawField },
  keys: readonly Key[],
  fk: ModelForeignKey,
  childTable: RawMetaTable,
): Promise<Result<{ field: RawField; values: unknown[] } | null>> {
  const at = fk.targetColumns.indexOf(columnOf(parent.key));
  if (at >= 0) {
    const field = fieldNamed(childTable, fk.columns[at]);
    return { kind: 'ok', value: field ? { field, values: [...keys] } : null };
  }
  const target = fk.targetColumns.length === 1 ? fieldNamed(parent.table, fk.targetColumns[0]) : undefined;
  const field = fieldNamed(childTable, fk.columns[0]);
  if (!target || !field) return { kind: 'ok', value: null };
  const read = await readRows(ready, parent, { [parent.key.name]: { in: keys } }, [target.name], keys.length + 1);
  if (read.kind === 'failed') return read;
  return { kind: 'ok', value: { field, values: read.value.nodes.map((node) => node[target.name]).filter((value) => value !== null && value !== undefined) } };
}

type Found = { effect: DeleteEffect; rows: Set<Key>; keyless: number; parents: Set<Key>; columns: Set<string>; uncounted?: true };

const entryOf = (parent: string, child: string, effect: Effect): Found => ({
  effect: { parent, child, effect, columns: [], rows: 0, parents: 0 },
  rows: new Set<Key>(),
  keyless: 0,
  parents: new Set<Key>(),
  columns: new Set<string>(),
});

/**
 * The schema model, and what deleting the selected rows does to the rows that point at them and are not selected, and
 * through a cascade to the rows that point at those, each row followed once, over at most 500 rows read: one
 * effect for each table, kind of effect and table it points at, with the union of the columns. A search chunk table the
 * backend keeps is left out, because its rows always go with their parent row. A table with no rows there gives none.
 */
export async function deleteEffects(
  ready: AppReady,
  selected: ReadonlyArray<{ tableName: string; keys: readonly Key[] }>,
): Promise<Result<{ model: SchemaModel; effects: DeleteEffect[] }>> {
  let model: SchemaModel;
  let chunks: Set<string>;
  try {
    [model, chunks] = await Promise.all([readSchemaModel(ready.context), chunkTableIds(ready.context)]);
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the foreign keys of the project database') };
  }
  const tables = new Map(ready.tables.map((table) => [sqlName(table), table]));
  const going = new Map(selected.map(({ tableName, keys }) => [tableName, new Set(keys)]));
  const queue = selected.map(({ tableName, keys }) => ({ parent: tableName, keys: [...keys] }));
  const found = new Map<string, Found>();
  const pointedAt = (table: string) => model.tables.some((other) => !chunks.has(other.id) && other.foreignKeys.some((fk) => fk.targetTable === table));
  let budget = MAX_DELETED_ROWS;

  while (queue.length > 0) {
    const { parent, keys } = queue.shift()!;
    const parentTable = tables.get(parent);
    const parentKey = parentTable && primaryKeyOf(parentTable);
    if (!parentKey) continue;
    for (const child of model.tables.filter((table) => !chunks.has(table.id))) {
      const childTable = tables.get(child.name);
      // Without a single-column key the rows are counted, but they cannot be told apart or followed further.
      const childKey = childTable && primaryKeyOf(childTable);
      const toParent = child.foreignKeys.filter((key) => key.targetTable === parent);
      // Rows without a key cannot be told apart, so two keys to the parent could count one row twice.
      const countable = childTable && (childKey || toParent.length === 1);
      for (const fk of toParent) {
        const effect = EFFECTS[fk.onDelete];
        const id = JSON.stringify([parent, child.name, effect]);
        const link = countable ? await linkValues(ready, { name: parent, table: parentTable, key: parentKey }, keys, fk, childTable) : undefined;
        if (link?.kind === 'failed') return link;
        if (!childTable || !link?.value) {
          found.set(id, { ...(found.get(id) ?? entryOf(parent, child.name, effect)), uncounted: true });
          continue;
        }
        const { field, values } = link.value;
        if (values.length === 0) continue;
        const select = childKey ? [childKey.name, field.name] : [field.name];
        const read = await readRows(ready, { name: child.name, table: childTable }, { [field.name]: { in: values } }, select, budget + 1);
        if (read.kind === 'failed') return read;
        budget = Math.max(0, budget - read.value.nodes.length);
        const own = going.get(child.name);
        const outside = childKey ? read.value.nodes.filter((node) => !own?.has(node[childKey.name] as Key)) : read.value.nodes;
        const truncated = childKey !== undefined && read.value.total > read.value.nodes.length;
        if (outside.length === 0 && !truncated) continue;

        const entry = found.get(id) ?? entryOf(parent, child.name, effect);
        found.set(id, entry);
        (fk.deleteSetColumns ?? fk.columns).forEach((column) => entry.columns.add(column));
        for (const node of outside) {
          if (childKey && isKey(node[childKey.name])) entry.rows.add(node[childKey.name] as Key);
          if (isKey(node[field.name])) entry.parents.add(node[field.name] as Key);
        }
        if (!childKey) {
          entry.keyless += read.value.total;
          if (effect === 'cascade' && pointedAt(child.name)) entry.effect.unfollowed = true;
          continue;
        }
        if (truncated) {
          // Past the read limit the count is only an upper bound, so this branch stops here.
          entry.effect.upTo = Math.max(entry.effect.upTo ?? 0, read.value.total);
          continue;
        }
        if (effect !== 'cascade') continue;
        // The cascaded rows go too, so the rows that point at them are followed once each.
        const cascaded = outside.map((node) => node[childKey.name]).filter(isKey);
        going.set(child.name, new Set([...(own ?? []), ...cascaded]));
        queue.push({ parent: child.name, keys: cascaded });
      }
    }
  }
  const effects = [...found.values()].map(({ effect, rows, keyless, parents, columns, uncounted }) => ({
    ...effect,
    columns: [...columns],
    rows: rows.size + keyless,
    parents: parents.size,
    ...(uncounted ? { uncounted } : {}),
  }));
  return { kind: 'ok', value: { model, effects } };
}
