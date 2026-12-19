import { type HarnessTool, type HarnessToolResult, identifierParam, listed, type PlanTarget, plural, strictObject, type ToolFailure } from '@agentic-kit/harness';
import { buildPostGraphileDelete, toDeleteMutationName } from '@constructive-io/graphql-query/generators';
import { z } from 'zod';

import { DESCRIBE_SCHEMA, failureFromErrors, noRowsChanged, type Result, suggest } from '../failure';
import { answerText, type GraphQLError, thrownText } from '../graphql-http';
import { databaseTarget } from '../ready';
import { type DeleteEffect, deleteEffects, pointOf, rowsOf, sqlName, tablesNotChecked } from '../records/delete-effects';
import { checkSelector, type DeleteRecordsReady, deleteRecordsReady, ONE_SELECTOR } from '../records/delete-selection';
import { cleanTable, findMetaTable, type RawMetaTable } from '../records/meta';
import { type AppReady, appReady, isSuspended, primaryKeyOf, recordsFailed, UNAVAILABLE } from '../records/rows';
import type { Resolved } from './index';

const DeleteTableZod = strictObject('a table', {
  table_name: identifierParam().describe('Name of the table to delete rows from (snake_case, singular or plural).'),
  rows: z
    .array(z.union([z.string(), z.number()]))
    .min(1)
    .describe('The rows to delete, by primary key, or "@<table>[<index>]" for a sample row seeded when the app was built.')
    .optional(),
  where: z
    .record(z.string(), z.unknown())
    .meta({ minProperties: 1, description: 'Delete every row whose columns have these values: column name (snake_case) -> value; null matches an empty column.' })
    .optional(),
  sample: z.literal(true).describe('Delete every sample row seeded when the app was built that is still there.').optional(),
  all: z.literal(true).describe('Delete every row of the table that the person signed in to the app can see.').optional(),
})
  .superRefine(checkSelector)
  .meta(ONE_SELECTOR);

const DeleteRecordsZod = strictObject('the input', {
  tables: z
    .array(DeleteTableZod)
    .min(1)
    .max(20)
    .describe('The tables to delete rows from, each with exactly one of rows, where, sample or all.'),
});

type DeleteRecordsParams = z.infer<typeof DeleteRecordsZod>;

export type DeleteRecordsDetails = {
  success: boolean;
  message: string;
  deletedCount: number;
  tables: Array<{ tableName: string; deleted: number; kept?: true; failed: Array<{ key: string | number; message: string }> }>;
  needsAuth?: boolean;
  code?: 'database-unavailable';
};

type TableResult = DeleteRecordsDetails['tables'][number];

/** The plan of a records delete: the exact rows as the target, and the card's preview. */
export function deleteRecordsPlan(ready: DeleteRecordsReady): Resolved {
  const { context, selection, notes } = ready;
  return {
    target: { ...databaseTarget(context, ready), rows: selection.tables.map(({ tableName, keys }) => ({ tableName, keys })) },
    preview: { kind: 'delete-records', ...selection },
    ...(notes.length ? { notes } : {}),
  };
}

type DatabaseTarget = Extract<PlanTarget, { kind: 'database' }>;

const sameTarget = (a: DatabaseTarget, b: DatabaseTarget): boolean =>
  a.database.id === b.database.id && a.apiEndpoint === b.apiEndpoint && a.account.userId === b.account.userId &&
  a.account.agent?.principalId === b.account.agent?.principalId && a.appUserId === b.appUserId;

type Planned = { tableName: string; table: RawMetaTable; keyName: string; keys: Array<string | number> };

/** The app table and key of each table of the rows to delete, still on the app API with a delete. */
function plannedRows(tables: RawMetaTable[], rows: ReadonlyArray<{ tableName: string; keys: Array<string | number> }>): Result<Planned[]> {
  const planned: Planned[] = [];
  for (const { tableName, keys } of rows) {
    const table = tables.find((candidate) => sqlName(candidate) === tableName);
    const key = table && primaryKeyOf(table);
    if (!table || !key || !table.query?.delete) {
      return {
        kind: 'failed',
        failure: {
          code: 'failed',
          message: `${tableName} changed on the app API after its rows were chosen, so nothing was deleted.`,
          hint: 'Review the rows and approve a new request.',
        },
      };
    }
    planned.push({ tableName, table, keyName: key.name, keys });
  }
  return { kind: 'ok', value: planned };
}


const NO_ROW_DELETED = 'The backend answered without the deleted row, so it does not exist, or this account may not delete it.';

// The server answers a delete that matched no row this account may delete with NOT_FOUND. The row was on the card,
// so it may have gone since, or a policy may let this account read it but not delete it: the same as no row.
const nothingDeleted = (errors: readonly GraphQLError[]): boolean =>
  errors.length > 0 && errors.every((error) => error?.extensions?.code === 'NOT_FOUND' && error.extensions.class !== 'internal');

/** One delete per row, in order, until the database is suspended, and the call's result from each row's answer. */
async function deleteRows({ adapter, tables }: AppReady, planned: readonly Planned[], kept: readonly string[]): Promise<HarnessToolResult<DeleteRecordsDetails>> {
  const all = tables.map(cleanTable);
  const results: TableResult[] = [];
  const errors: GraphQLError[] = [];
  let suspended = false;
  for (const { tableName, table: rawTable, keyName, keys } of planned) {
    if (suspended) break;
    const table = cleanTable(rawTable);
    const mutation = buildPostGraphileDelete(table, all).toString();
    const mutationName = toDeleteMutationName(table.name, table);
    const result: TableResult = { tableName, deleted: 0, failed: [] };
    results.push(result);
    for (const key of keys) {
      let rowErrors: GraphQLError[];
      try {
        const answer = await adapter.execute<Record<string, unknown>>(mutation, { input: { [keyName]: key } });
        if (answer.ok) {
          if (answer.data?.[mutationName]) result.deleted += 1;
          else result.failed.push({ key, message: NO_ROW_DELETED });
          continue;
        }
        if (isSuspended(answer.errors)) {
          suspended = true;
          break;
        }
        if (nothingDeleted(answer.errors)) {
          result.failed.push({ key, message: NO_ROW_DELETED });
          continue;
        }
        rowErrors = answer.errors;
      } catch (err) {
        // The request threw before any answer came back, so the error is the local one.
        rowErrors = [{ message: thrownText(err), extensions: { code: 'NETWORK' } }];
      }
      errors.push(...rowErrors);
      result.failed.push({ key, message: answerText(rowErrors) });
    }
  }

  const deletedCount = results.reduce((sum, result) => sum + result.deleted, 0);
  const failedCount = results.reduce((sum, result) => sum + result.failed.length, 0);
  const details = { deletedCount, tables: [...results, ...kept.map((tableName): TableResult => ({ tableName, deleted: 0, kept: true, failed: [] }))] };
  const done = results.filter((result) => result.deleted > 0);
  const message = [
    done.length ? `Deleted ${listed(done.map((result, index) => `${index === 0 ? plural(result.deleted, 'row') : result.deleted} from ${result.tableName}`))}.` : '',
    ...results.filter((result) => result.failed.length > 0).map(({ tableName, failed: [first, ...rest] }) =>
      `${plural(rest.length + 1, 'row')} of ${tableName} ${rest.length ? 'were' : 'was'} not deleted (${first.key}: ${first.message}).`),
    kept.length ? `Nothing was deleted from ${listed(kept)}: the person unticked ${kept.length === 1 ? 'it, or it' : 'them, or they'} had no rows to delete.` : '',
  ].filter(Boolean).join(' ');

  const failed = (failure: ToolFailure) => recordsFailed<DeleteRecordsDetails>(failure, details);
  if (suspended) {
    const before = deletedCount === 0 ? 'No rows were deleted.' : `${deletedCount === 1 ? '1 row was' : `${deletedCount} rows were`} deleted before it stopped.`;
    return failed({ code: 'database-unavailable', message: `${UNAVAILABLE} ${before}` });
  }
  if (failedCount > 0 && deletedCount === 0) {
    const tables = listed(results.map((result) => result.tableName));
    const action = `Failed to delete rows from ${tables}`;
    const [first] = results;
    const meaning = { rows: { table: first.tableName, keys: first.failed.map((row) => row.key) }, change: `the delete from ${tables}` };
    return failed(errors.length ? failureFromErrors(errors, action, meaning) : noRowsChanged(action, DESCRIBE_SCHEMA));
  }
  if (failedCount > 0) {
    return failed({
      code: 'partial',
      message,
      hint: 'Fix what the backend said about the rows in details.tables, then try again with only those rows: the deleted rows are gone.',
    });
  }
  return {
    content: [{ type: 'text', text: message }],
    details: { success: true, message, ...details },
    calls: done.map(({ tableName }) => suggest('list_records', { table_name: tableName }, `See the rows of ${tableName} that are left`)),
  };
}

/** Why the approved rows cannot go while the person keeps the table that `effect` reaches, and what to do instead. */
function keptReached(effect: DeleteEffect): string {
  const { parent, child } = effect;
  const what = effect.effect === 'cascade'
    ? `deleting ${parent} deletes them too`
    : effect.effect === 'set_null'
      ? `deleting ${parent} clears ${listed(effect.columns)} on them`
      : effect.effect === 'set_default'
        ? `deleting ${parent} sets ${listed(effect.columns)} to ${effect.columns.length === 1 ? 'its default' : 'their defaults'} on them`
        : `${parent} rows can't be deleted while they're there`;
  return `You kept ${child}, but ${rowsOf(effect)} ${pointOf(effect)} at ${parent} you'd delete, and ${what}. Approve again with ${child} ticked, or keep ${parent} too.`;
}

/** Why the check could not rule out that the approved rows reach `table`, which the person kept, and what to do. */
function keptNotChecked(effect: DeleteEffect, table: string): string {
  if (effect.upTo) return `Nothing was deleted: there are too many related rows to check that ${table} stays untouched. Delete in smaller steps, or tick ${table}.`;
  const why = effect.uncounted
    ? `the ${effect.child} rows that point at ${effect.parent} can't be counted`
    : `the rows that point at the ${effect.child} rows it deletes can't be followed`;
  return `Nothing was deleted: ${why}, so it can't check that ${table} stays untouched. Tick ${table}, or keep ${effect.parent} too.`;
}

export const deleteRecordsTool: HarnessTool<typeof DeleteRecordsZod, DeleteRecordsDetails> = {
  name: 'delete_records',
  label: 'Delete records',
  description:
    "Delete rows from one or more tables in the project's app database: rows named by primary key, the rows whose columns have given values, the sample rows seeded when the app was built, or every row. One call for every table: the person sees the exact rows first and can keep any table.",
  promptSnippet: 'delete_records: delete rows from one or many tables, by key, by column values, the sample rows, or all rows. Gated.',
  parameters: DeleteRecordsZod,
  effect: 'destructive',
  async execute(params: DeleteRecordsParams, ctx) {
    const approved = ctx.approved?.kind === 'database' ? ctx.approved : undefined;
    const fail = (failure: ToolFailure) => recordsFailed<DeleteRecordsDetails>(failure, { deletedCount: 0, tables: [] });
    if (!approved?.rows) {
      // The same checks as the gate, so a call that cannot run fails the same way; a call that can still deletes
      // nothing, because only an approved target says which rows the person saw and kept.
      const ready = await deleteRecordsReady(params, ctx.cwd);
      if (ready.kind === 'failed') return fail(ready.failure);
      return fail({
        code: 'failed',
        message: 'This delete has no approval (it may have expired), so nothing was deleted. Ask again to see the rows and approve them.',
      });
    }

    const ready = await appReady(ctx.cwd, 'deleted');
    if (ready.kind === 'failed') return fail(ready.failure);
    if (!sameTarget(approved, databaseTarget(ready.value.context, ready.value))) {
      return fail({
        code: 'failed',
        message: 'The current project or app sign-in does not match the approved delete target, so nothing was deleted.',
        hint: 'Review the rows and approve a new request.',
      });
    }
    const planned = plannedRows(ready.value.tables, approved.rows);
    if (planned.kind === 'failed') return fail(planned.failure);
    // A table of the input that the approved rows leave out was unticked, or had no rows when the card was built.
    const approvedTables = new Set(planned.value.map((entry) => entry.table));
    const kept = params.tables
      .map((input) => findMetaTable(ready.value.tables, input.table_name))
      .filter((table): table is RawMetaTable => Boolean(table) && !approvedTables.has(table!))
      .map(sqlName);
    if (kept.length > 0) {
      const found = await deleteEffects(ready.value, approved.rows);
      if (found.kind === 'failed') return fail(found.failure);
      const { effects, model } = found.value;
      const reached = effects.find((effect) => !effect.uncounted && kept.includes(effect.child));
      if (reached) return fail({ code: 'conflict', message: keptReached(reached) });
      // An effect the check could not count or follow may still reach a kept table, so it counts as reaching it.
      for (const effect of effects) {
        const table = tablesNotChecked(effect, model).find((name) => kept.includes(name));
        if (table) return fail({ code: 'conflict', message: keptNotChecked(effect, table) });
      }
    }
    return deleteRows(ready.value, planned.value, kept);
  },
};
