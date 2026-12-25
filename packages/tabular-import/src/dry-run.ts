import { comparable, present } from './key-values';
import type { CsvTable } from './parse';
import { type LinkIndex, type PlannedRow, planRows } from './plan';
import type { DuplicateMode, ImportChoice, ImportField, ImportTable, MatchKeySpec } from './types';

type Values = Record<string, unknown>;
type DryRunSource = { rows: readonly PlannedRow[]; table?: ImportTable }
  | { csv: CsvTable; table: ImportTable; choice: ImportChoice; links?: LinkIndex };

export type DryRunInput = DryRunSource & {
  duplicateMode: DuplicateMode;
  matchKey: MatchKeySpec;
  updateColumns?: readonly string[];
  /** Return one existing row or null per distinct key, in request order. */
  lookupExisting: (keys: Values[]) => Promise<ReadonlyArray<Values | null>>;
};

export type DryRunRowPreview = {
  row: number;
  action: 'insert' | 'update' | 'skip' | 'fail';
  matchKeyValues: Values;
  reason?: string;
  existing?: Values;
  diff?: Array<{ column: string; before: unknown; after: unknown }>;
  changed?: boolean;
};

export type DryRunPreview = {
  total: number;
  toInsert: number;
  toUpdate: number;
  toSkip: number;
  toFail: number;
  rows: DryRunRowPreview[];
};

const identity = (value: unknown, field?: ImportField) => [
  field && ['integer', 'bigint', 'decimal'].includes(field.kind) ? 'numeric' : typeof value,
  comparable(value, field)
];

/**
 * Simulate match-key conflicts, not other database constraints or concurrent writes.
 * Upserts without writable columns skip; an unchanged writable patch is still an update.
 */
export async function previewDuplicates(input: DryRunInput): Promise<DryRunPreview> {
  const { table, duplicateMode, matchKey, lookupExisting, updateColumns } = input;
  const rows = 'rows' in input ? input.rows : planRows(input.csv, input.table, input.choice, input.links);
  const fields = new Map(table?.fields.map((field) => [field.name, field]));
  const columns = [...new Set(matchKey.columns)];
  const primaryColumns = new Set([
    ...table?.fields.filter((field) => field.primaryKey).map((field) => field.name) ?? [],
    ...table?.uniqueConstraints?.filter((constraint) => constraint.isPrimary).flatMap((constraint) => constraint.columns) ?? []
  ]);
  const protectedColumns = new Set([
    ...columns, ...table?.ownerFields ?? [], ...primaryColumns
  ]);
  const distinct = new Map<string, Values>();
  const prepared = rows.map(({ row, problems, values }) => {
    const matchKeyValues = Object.fromEntries(columns.filter((column) => Object.hasOwn(values, column))
      .map((column) => [column, values[column]]));
    const missing = columns.filter((column) => !Object.hasOwn(matchKeyValues, column) || !present(matchKeyValues[column]));
    const required = duplicateMode === 'upsert' ? missing[0]
      : missing.find((column) => fields.get(column)?.required || primaryColumns.has(column));
    const reason = problems[0]?.reason ?? (!columns.length ? 'Choose match-key columns.'
      : required !== undefined ? `A value is missing for match-key column “${required}”.` : undefined);
    const key = reason === undefined && !missing.length
      ? JSON.stringify(columns.map((column) => identity(matchKeyValues[column], fields.get(column))))
      : undefined;
    if (key !== undefined && !distinct.has(key)) distinct.set(key, matchKeyValues);
    return { row, values, matchKeyValues, reason, key };
  });

  const found = distinct.size ? await lookupExisting([...distinct.values()]) : [];
  if (found.length !== distinct.size || [...found].some((row) => row !== null
    && (typeof row !== 'object' || Array.isArray(row)))) {
    throw new Error('Match-key lookup must return one existing row or null per requested key.');
  }
  const state = new Map([...distinct.keys()].map((key, index) => [key, found[index]]));
  const result: DryRunPreview = { total: rows.length, toInsert: 0, toUpdate: 0, toSkip: 0, toFail: 0, rows: [] };
  for (const { row, values, matchKeyValues, reason, key } of prepared) {
    const base = { row, matchKeyValues };
    if (reason !== undefined) {
      result.toFail += 1;
      result.rows.push({ ...base, action: 'fail', reason });
      continue;
    }
    if (key === undefined) {
      result.toInsert += 1;
      result.rows.push({ ...base, action: 'insert' });
      continue;
    }
    const existing = state.get(key)!;
    if (existing === null) {
      state.set(key, { ...values });
      result.toInsert += 1;
      result.rows.push({ ...base, action: 'insert' });
    } else if (duplicateMode === 'fail') {
      result.toFail += 1;
      result.rows.push({ ...base, action: 'fail', reason: 'The match key already exists.', existing });
    } else {
      const patch = [...new Set(updateColumns ?? Object.keys(values))].filter((column) =>
        Object.hasOwn(values, column) && values[column] !== undefined && !protectedColumns.has(column));
      if (duplicateMode === 'skip' || !patch.length) {
        result.toSkip += 1;
        result.rows.push({ ...base, action: 'skip', reason: 'The match key already exists.', existing });
        continue;
      }
      const diff = patch.flatMap((column) => {
        const before = Object.hasOwn(existing, column) ? existing[column] : undefined;
        const after = values[column];
        const field = fields.get(column);
        return Object.is(before, after) || (before != null && after != null
          && JSON.stringify(identity(before, field)) === JSON.stringify(identity(after, field)))
          ? [] : [{ column, before, after }];
      });
      state.set(key, { ...existing, ...Object.fromEntries(patch.map((column) => [column, values[column]])) });
      result.toUpdate += 1;
      result.rows.push({ ...base, action: 'update', existing, diff, changed: diff.length > 0 });
    }
  }
  return result;
}
