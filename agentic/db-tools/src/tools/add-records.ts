import { type HarnessTool, identifierParam, strictObject } from '@agentic-kit/harness';
import {
  buildPostGraphileCreate,
  toCreateMutationName,
  toTableFieldName,
} from '@constructive-io/graphql-query/generators';
import { z } from 'zod';

import type { Result } from '../failure';
import { cleanTable } from '../records/meta';
import { type RecordsDetails, recordsFailed, type RecordsReady, recordsReady, writeRecords } from '../records/rows';

const AddRecordsZod = strictObject('the input', {
  table_name: identifierParam()
    .describe('Name of the table to insert rows into (snake_case, singular or plural).'),
  records: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, { error: 'give at least one row' })
    .describe(
      'Rows to insert. Each is an object of the table\'s column names (snake_case) → value. A value "@<table>[<index>]" is the id of a sample row seeded when the app was built.',
    ),
});

type AddRecordsParams = z.infer<typeof AddRecordsZod>;

/** What add_records checks before it changes anything: rows to add, the project, its data endpoint, an app sign-in, the table on the app's API, and every record's keys and seeded-row values. */
export function addRecordsReady(params: AddRecordsParams, cwd: string): Promise<Result<RecordsReady>> {
  return recordsReady('insert', params, cwd);
}

export const addRecordsTool: HarnessTool<typeof AddRecordsZod, RecordsDetails> = {
  name: 'add_records',
  label: 'Add records',
  description: "Insert one or more rows into a table in the project's app database.",
  promptSnippet: 'add_records: insert rows into an existing table. Gated.',
  parameters: AddRecordsZod,
  effect: 'write',
  async execute(params: AddRecordsParams, ctx) {
    const ready = await addRecordsReady(params, ctx.cwd);
    if (ready.kind === 'failed') return recordsFailed(ready.failure);
    const { userId, tables, records } = ready.value;

    const table = cleanTable(ready.value.table);
    const singularName = toTableFieldName(table.name, table);

    // Constructive app tables scope rows by entityId (the owning user's id). The
    // create input requires it, but callers won't know it — backfill it with the
    // signed-in user's id from the Preview session when the table has the column
    // and the record omits it.
    const hasEntityId = table.fields.some((f) => f.name === 'entityId');
    const inputs = records.map((record) => ({
      [singularName]: hasEntityId && userId && record.entityId == null ? { ...record, entityId: userId } : record,
    }));

    const mutation = buildPostGraphileCreate(table, tables.map(cleanTable)).toString();
    return writeRecords('insert', params.table_name, ready.value, mutation, toCreateMutationName(table.name, table), inputs);
  },
};
