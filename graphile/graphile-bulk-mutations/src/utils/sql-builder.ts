/**
 * SQL builder utilities for bulk mutations.
 *
 * Provides parameterized SQL generation for VALUES clauses, ON CONFLICT
 * clauses, and SET patches. Handles auto-batching when the parameter
 * count would exceed PostgreSQL's 32K limit.
 *
 * IMPORTANT: All mutation queries use `RETURNING <pk_columns>` instead of
 * `RETURNING *` to respect column-level SELECT grants. The caller is
 * responsible for doing a follow-up SELECT using the returned PKs to
 * resolve the full row through PostGraphile's grant-aware query pipeline.
 * See: https://github.com/pyramation/graphile-column-privileges-mutations
 */

import { PG_MAX_PARAMS } from '../types';

export interface ColumnSpec {
  name: string;
  sqlType: string;
}

export interface InsertBatch {
  text: string;
  values: unknown[];
}

/**
 * Builds parameterized INSERT ... VALUES SQL with optional ON CONFLICT clause.
 * Auto-splits into multiple batches when parameter count exceeds PG_MAX_PARAMS.
 *
 * Uses `RETURNING <returningColumns>` (typically primary key columns) instead
 * of `RETURNING *` to avoid permission errors with column-level SELECT grants.
 */
export function buildBulkInsertSQL(
  tableName: string,
  columns: ColumnSpec[],
  rows: Record<string, unknown>[],
  returningColumns: string[],
  onConflict?: {
    conflictColumns?: string[];
    action: 'IGNORE';
  } | {
    conflictColumns: string[];
    action: 'UPDATE';
    updateColumns?: string[];
  }
): InsertBatch[] {
  // PostgreSQL requires INSERT on every column named in the target list, even
  // for DEFAULT, so a plain insert names only the columns some row provides.
  // Upsert keeps them all: its default SET clause is built from them.
  const inserted = onConflict?.action === 'UPDATE'
    ? columns
    : columns.filter((c) => rows.some((row) => row[c.name] !== undefined));
  const colNames = inserted.map((c) => `"${c.name}"`);
  const colsPerRow = inserted.length;
  const maxRowsPerBatch = colsPerRow ? Math.floor(PG_MAX_PARAMS / colsPerRow) : rows.length;

  const returningClause = returningColumns.length > 0
    ? returningColumns.map((c) => `"${c}"`).join(', ')
    : '*';

  const batches: InsertBatch[] = [];
  for (let offset = 0; offset < rows.length; offset += maxRowsPerBatch) {
    const batchRows = rows.slice(offset, offset + maxRowsPerBatch);
    const values: unknown[] = [];
    const valuePlaceholders: string[] = [];

    for (const row of batchRows) {
      const placeholders: string[] = [];
      for (const col of inserted) {
        const val = row[col.name];
        if (val === undefined) {
          placeholders.push('DEFAULT');
        } else if (val === null) {
          placeholders.push('NULL');
        } else {
          values.push(val);
          placeholders.push(`$${values.length}::${col.sqlType}`);
        }
      }
      valuePlaceholders.push(`(${placeholders.join(', ')})`);
    }

    // With no provided column at all, a zero-column SELECT inserts all-default rows.
    let text = colsPerRow
      ? `INSERT INTO ${tableName} (${colNames.join(', ')})\nVALUES ${valuePlaceholders.join(',\n       ')}`
      : `INSERT INTO ${tableName}\nSELECT FROM generate_series(1, ${batchRows.length})`;

    if (onConflict) {
      if (onConflict.conflictColumns && onConflict.conflictColumns.length > 0) {
        const colList = onConflict.conflictColumns.map((c) => `"${c}"`).join(', ');
        text += `\nON CONFLICT (${colList})`;
      } else {
        text += '\nON CONFLICT';
      }

      if (onConflict.action === 'IGNORE') {
        text += ' DO NOTHING';
      } else if (onConflict.action === 'UPDATE') {
        const setCols =
          onConflict.updateColumns && onConflict.updateColumns.length > 0
            ? onConflict.updateColumns
            : columns.map((c) => c.name);
        const setClause = setCols
          .map((c) => `"${c}" = EXCLUDED."${c}"`)
          .join(', ');
        text += ` DO UPDATE SET ${setClause}`;
      }
    }

    text += `\nRETURNING ${returningClause}`;

    batches.push({ text, values });
  }

  return batches;
}

/**
 * Builds a parameterized UPDATE ... SET ... WHERE SQL statement.
 *
 * Uses `RETURNING <returningColumns>` (typically primary key columns) instead
 * of `RETURNING *` to avoid permission errors with column-level SELECT grants.
 */
export function buildBulkUpdateSQL(
  tableName: string,
  patch: Record<string, unknown>,
  columns: ColumnSpec[],
  returningColumns: string[],
  whereClause: string,
  whereParams: unknown[]
): { text: string; values: unknown[] } {
  const values: unknown[] = [];
  const setClauses: string[] = [];

  for (const [fieldName, value] of Object.entries(patch)) {
    const col = columns.find((c) => c.name === fieldName);
    if (!col) continue;
    if (value === undefined) continue;

    values.push(value);
    setClauses.push(`"${col.name}" = $${values.length}::${col.sqlType}`);
  }

  if (setClauses.length === 0) {
    throw new Error('No columns to update in patch');
  }

  // Renumber where params to follow set params
  const offset = values.length;
  const renumberedWhere = whereClause.replace(
    /\$(\d+)/g,
    (_, n) => `$${parseInt(n) + offset}`
  );
  values.push(...whereParams);

  const returningClause = returningColumns.length > 0
    ? returningColumns.map((c) => `"${c}"`).join(', ')
    : '*';

  const text = `UPDATE ${tableName}\nSET ${setClauses.join(', ')}\nWHERE ${renumberedWhere}\nRETURNING ${returningClause}`;

  return { text, values };
}

/**
 * Builds a parameterized DELETE ... WHERE SQL statement.
 *
 * Uses `RETURNING <returningColumns>` (typically primary key columns) instead
 * of `RETURNING *` to avoid permission errors with column-level SELECT grants.
 */
export function buildBulkDeleteSQL(
  tableName: string,
  returningColumns: string[],
  whereClause: string,
  whereParams: unknown[]
): { text: string; values: unknown[] } {
  const returningClause = returningColumns.length > 0
    ? returningColumns.map((c) => `"${c}"`).join(', ')
    : '*';

  const text = `DELETE FROM ${tableName}\nWHERE ${whereClause}\nRETURNING ${returningClause}`;
  return { text, values: [...whereParams] };
}
