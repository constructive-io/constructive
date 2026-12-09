import { type HarnessTool, identifierParam, strictObject } from '@agentic-kit/harness';
import { buildPostGraphileUpdate, toPatchFieldName, toUpdateMutationName } from '@constructive-io/graphql-query/generators';
import { z } from 'zod';

import type { Result } from '../failure';
import { cleanTable, type RawField } from '../records/meta';
import { columnOf, fieldsOf, invalid, primaryKeyOf, type RecordsDetails, recordsFailed, type RecordsReady, recordsReady, writeRecords } from '../records/rows';

const UpdateRecordsZod = strictObject('the input', {
  table_name: identifierParam()
    .describe('Name of the table whose rows to change (snake_case, singular or plural).'),
  records: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, { error: 'give at least one row' })
    .describe(
      'One object per row. Its primary key column (usually "id") names the row: its id, or "@<table>[<index>]" for a sample row seeded when the app was built. The other keys are the columns to set, by column name (snake_case); a value may also be "@<table>[<index>]".',
    ),
});

type UpdateRecordsParams = z.infer<typeof UpdateRecordsZod>;

/** What update_records checks before it changes anything: the table on the app's API, its key, and for every record the row it names and the columns it sets. */
export async function updateRecordsReady(params: UpdateRecordsParams, cwd: string): Promise<Result<RecordsReady & { primaryKey: RawField }>> {
  const ready = await recordsReady('update', params, cwd);
  if (ready.kind === 'failed') return ready;
  const { table, records } = ready.value;
  const primaryKey = primaryKeyOf(table);
  if (!primaryKey) {
    return { kind: 'failed', failure: { code: 'unsupported', message: `${params.table_name} has no single-column primary key, so its rows can't be named.` } };
  }
  if (!table.query?.update) {
    return { kind: 'failed', failure: { code: 'unsupported', message: `The app API can't update ${params.table_name} rows.` } };
  }
  const fields = new Map(fieldsOf(table).map((field) => [field.name, field]));
  const keyColumn = columnOf(primaryKey);
  for (const [index, { [primaryKey.name]: key, ...patch }] of records.entries()) {
    if (key == null) return invalid(`Row ${index} names no row: give its "${keyColumn}".`);
    const kept = Object.keys(patch).find((name) => fields.get(name)?.isWritableOnUpdate === false);
    if (kept) return invalid(`Row ${index} sets "${columnOf(fields.get(kept)!)}", which the app API does not let anyone change.`);
    if (Object.keys(patch).length === 0) return invalid(`Row ${index} sets no column besides "${keyColumn}".`);
  }
  return { kind: 'ok', value: { ...ready.value, primaryKey } };
}

export const updateRecordsTool: HarnessTool<typeof UpdateRecordsZod, RecordsDetails> = {
  name: 'update_records',
  label: 'Update records',
  description:
    "Set columns on rows that are already in the project's app database, each row named by its primary key. Use it to link rows, for example a key column of a row add_records made to a sample row seeded when the app was built.",
  promptSnippet: 'update_records: set columns on existing rows by primary key, such as linking rows. Gated.',
  parameters: UpdateRecordsZod,
  effect: 'destructive',
  async execute(params: UpdateRecordsParams, ctx) {
    const ready = await updateRecordsReady(params, ctx.cwd);
    if (ready.kind === 'failed') return recordsFailed(ready.failure);
    const { tables, records, primaryKey } = ready.value;

    const table = cleanTable(ready.value.table);
    const patchField = toPatchFieldName(table.name, table);
    const inputs = records.map(({ [primaryKey.name]: key, ...patch }) => ({ [primaryKey.name]: key, [patchField]: patch }));

    const mutation = buildPostGraphileUpdate(table, tables.map(cleanTable)).toString();
    return writeRecords('update', params.table_name, ready.value, mutation, toUpdateMutationName(table.name, table), inputs);
  },
};
