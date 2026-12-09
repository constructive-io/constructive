import { type HarnessTool, identifierParam, plural, strictObject, type ToolFailure } from '@agentic-kit/harness';
import { z } from 'zod';

import { failedResult, suggest } from '../failure';
import { readRows } from '../records/delete-effects';
import { filterOf, pickTable } from '../records/delete-selection';
import { appReady, asColumns, fieldsOf, isRowRef, keyFieldsOf, seededIds } from '../records/rows';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;

/** Rows and where exclude each other: the rule as a JSON Schema states it. */
export const ROWS_OR_WHERE = { not: { required: ['rows', 'where'] }, 'x-rule': 'Give rows or where, not both.' };

/** The check of `ROWS_OR_WHERE`, and of a where that names a column, for the input schema of a records list. */
export function checkRowsOrWhere(input: { rows?: unknown[]; where?: Record<string, unknown> }, ctx: z.RefinementCtx): void {
  if (input.rows && input.where) ctx.addIssue({ code: 'custom', message: 'it gives rows and where: give only one of them' });
  if (input.where && Object.keys(input.where).length === 0) {
    ctx.addIssue({ code: 'custom', message: 'names no column: give a column and the value its rows have, or leave where out for every row', path: ['where'] });
  }
}

const ListRecordsZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table to read rows from (snake_case, singular or plural).'),
  rows: z
    .array(z.union([z.string(), z.number()]))
    .min(1)
    .describe('Read only these rows, by their single-column primary key, or "@<table>[<index>]" for a sample row seeded when the app was built.')
    .optional(),
  where: z
    .record(z.string(), z.unknown())
    .meta({ minProperties: 1, description: 'Read only the rows whose columns have these values: column name (snake_case) -> value; null matches an empty column.' })
    .optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .describe(`The most rows to read, at most ${MAX_LIMIT} (default ${DEFAULT_LIMIT}).`)
    .optional(),
})
  .superRefine(checkRowsOrWhere)
  .meta(ROWS_OR_WHERE);

type ListRecordsParams = z.infer<typeof ListRecordsZod>;

export type ListRecordsDetails = {
  table: string;
  /** Each row the read returned, by column name with the key columns first, in the order of the primary key when the table has one. */
  rows: Record<string, unknown>[];
  /** How many rows the read selects in all; more than `rows` holds when the limit left some out. */
  total: number;
  /** What the read found, in one sentence. */
  message: string;
};

export const listRecordsTool: HarnessTool<typeof ListRecordsZod, ListRecordsDetails> = {
  name: 'list_records',
  label: 'List records',
  description:
    "Read rows of a table in the project's app database as the user signed in to the app: every column, the key columns first, in the order of the primary key when the table has one, with how many rows match. Rows the table's rules hide from that user are not there.",
  promptSnippet: 'list_records: read rows of a table as the app user.',
  parameters: ListRecordsZod,
  effect: 'read',
  async execute(params: ListRecordsParams, ctx) {
    const failed = (failure: ToolFailure) => failedResult<ListRecordsDetails>(failure, { table: params.table_name, rows: [], total: 0, message: failure.message });
    const ready = await appReady(ctx.cwd, 'read');
    if (ready.kind === 'failed') return failed(ready.failure);
    const pick = pickTable(ready.value.tables, params);
    if (pick.kind === 'failed') return failed(pick.failure);
    const named = [...(params.rows ?? []), ...Object.values(params.where ?? {})].some(isRowRef);
    const seeded = named ? await seededIds(ctx.cwd) : ({ kind: 'ok', value: new Map() } as const);
    if (seeded.kind === 'failed') return failed(seeded.failure);
    const filter = filterOf(pick.value, seeded.value);
    if (filter.kind === 'failed') return failed(filter.failure);

    const { name, table } = pick.value;
    const keys = keyFieldsOf(table);
    const fields = [...keys, ...fieldsOf(table).filter((field) => !keys.includes(field))];
    const limit = params.limit ?? DEFAULT_LIMIT;
    const orderBy = keys.length ? keys.map((key) => ({ field: key.name, direction: 'asc' as const })) : undefined;
    const read = await readRows(ready.value, pick.value, filter.value, fields.map((field) => field.name), limit, { orderBy, done: 'read' });
    if (read.kind === 'failed') return failed(read.failure);

    const rows = read.value.nodes.map((node) => asColumns(node, fields));
    const { total } = read.value;
    const selected = params.rows || params.where ? ' that match' : '';
    const order = keys.length ? ', in the order of the primary key' : '';
    const message = rows.length === 0
      ? selected ? `No row of ${name} that the user signed in to the app can see matches.` : `${name} has no rows that the user signed in to the app can see.`
      : rows.length < total
        ? `${rows.length} of the ${plural(total, 'row')} of ${name}${selected}${order}; the limit left out the rest.`
        : `${plural(total, 'row')} of ${name}${selected}${order}.`;
    const fitsOneRead = rows.length < total && total <= MAX_LIMIT;
    return {
      content: [{ type: 'text', text: [message, ...rows.map((row) => JSON.stringify(row))].join('\n') }],
      details: { table: name, rows, total, message },
      ...(fitsOneRead ? { calls: [suggest('list_records', { ...params, limit: total }, `Read all ${plural(total, 'row')}`)] } : {}),
    };
  },
};
