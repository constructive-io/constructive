import type { PlannedRow } from './plan';
import { delay, sendWithRetry } from './retry';
import type { ImportTable } from './types';
import {
  type BulkWriteTransport, defaultClassifyError, type WriteJournal, type WriteOptions, type WriteResult, writeRows
} from './writer';

type Values = Record<string, unknown>;

/** A transport that reports the ids it creates and can undo its writes. */
export interface ImportRunTransport extends BulkWriteTransport {
  /** Resolve to the primary key of the new row. */
  createOne(values: Values): Promise<string>;
  /** `ids` are the primary keys of the rows that were inserted, in request order. */
  bulkCreate?(input: Parameters<NonNullable<BulkWriteTransport['bulkCreate']>>[0]):
  Promise<{ affectedCount?: number; ids: string[] }>;
  /** Required to update rows: the current row, keyed like the values that `updateOne` accepts. */
  readRow?(id: string): Promise<Values | null>;
  /** Resolve when the row is already gone. */
  deleteOne(id: string): Promise<unknown>;
}

export type UpdatedRowSnapshot = {
  id: string;
  /** The row as it was before the update. */
  before: Values;
  /** The columns that the update wrote, and that a rollback restores. */
  columns: string[];
};

export type ImportRunTable = {
  table: string;
  created: string[];
  updated: UpdatedRowSnapshot[];
  /** Writes that may have committed without a known id. A rollback cannot undo them. */
  unconfirmed: number;
};

/** What one import wrote, as plain JSON. Tables are listed parents first. */
export type ImportRunManifest = {
  runId: string;
  tables: ImportRunTable[];
};

export type ImportRunOptions = WriteOptions & { runId?: string };

export const newRunId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function runJournal(
  entry: ImportRunTable,
  transport: ImportRunTransport,
  onRow?: (id: string, row: PlannedRow) => void
): WriteJournal {
  return {
    ...(transport.readRow ? { readRow: (id: string) => transport.readRow!(id) } : {}),
    created(id, row) {
      entry.created.push(id);
      if (row) onRow?.(id, row);
    },
    updated(id, before, columns, row) {
      entry.updated.push({ id, before: { ...before }, columns: [...columns] });
      onRow?.(id, row);
    },
    matched(id, row) {
      onRow?.(id, row);
    },
    unconfirmed(rows) {
      entry.unconfirmed += rows;
    }
  };
}

/** `writeRows` for one table, with a manifest that `rollbackImportRun` accepts. */
export async function executeImportRun(
  transport: ImportRunTransport,
  table: ImportTable,
  rows: readonly PlannedRow[],
  options: ImportRunOptions = {}
): Promise<{ result: WriteResult; manifest: ImportRunManifest }> {
  const { runId = newRunId(), ...writeOptions } = options;
  const entry: ImportRunTable = { table: table.name, created: [], updated: [], unconfirmed: 0 };
  const result = await writeRows(transport, table, rows, writeOptions, runJournal(entry, transport));
  return { result, manifest: { runId, tables: [entry] } };
}

export type RollbackTransport = Pick<ImportRunTransport, 'deleteOne' | 'updateOne'>;

export type RollbackOptions = Pick<WriteOptions,
'signal' | 'maxRateLimitRetries' | 'baseBackoffMs' | 'maxBackoffMs' | 'sleep' | 'classifyError' | 'onRateLimitWait'>;

export type RollbackFailure = { table: string; id: string; action: 'delete' | 'restore'; reason: string };

export type RollbackResult = {
  /** True when everything that the run wrote is undone. */
  complete: boolean;
  deleted: number;
  restored: number;
  failures: RollbackFailure[];
  /** What is still to undo. Pass it to `rollbackImportRun` to retry. */
  remaining: ImportRunManifest;
  stopReason: string | null;
};

/**
 * Undo a run, children first: restore updated columns, then delete created rows.
 * A table that cannot be fully undone leaves its parents untouched, so that a
 * cascading delete cannot remove rows that still point at them. That includes
 * `unconfirmed` writes: check for them, then set the count to 0 and retry.
 * Restoring overwrites edits made to those columns after the import.
 */
export async function rollbackImportRun(
  manifest: ImportRunManifest,
  transportFor: (table: string) => RollbackTransport,
  options: RollbackOptions = {}
): Promise<RollbackResult> {
  const {
    signal, maxRateLimitRetries = 5, baseBackoffMs = 500, maxBackoffMs = 30_000, sleep = delay,
    classifyError = defaultClassifyError, onRateLimitWait
  } = options;
  const remaining = manifest.tables.map((entry) => ({ ...entry, created: [...entry.created], updated: [...entry.updated] }));
  const failures: RollbackFailure[] = [];
  let deleted = 0;
  let restored = 0;
  let stopReason: string | null = null;
  const halted = () => stopReason !== null || signal?.aborted;

  async function send(action: () => Promise<unknown>, failure: Omit<RollbackFailure, 'reason'>) {
    const result = await sendWithRetry(action, {
      maxRateLimitRetries, baseBackoffMs, maxBackoffMs, sleep, classifyError, onRateLimitWait, halted, signal
    });
    if (result.ok === true) return true;
    if (result.error.kind !== 'not_sent') {
      failures.push({ ...failure, reason: result.error.message });
      if (result.error.kind === 'fatal') stopReason = result.error.message;
    }
    return false;
  }

  for (const entry of [...remaining].reverse()) {
    if (halted()) break;
    const transport = transportFor(entry.table);
    const created = new Set(entry.created);
    // A row that the run created is deleted, so its later updates need no restore.
    entry.updated = entry.updated.filter(({ id }) => !created.has(id));
    const before = failures.length;

    const restore = async () => {
      const blocked = new Set<string>();
      for (const snapshot of [...entry.updated].reverse()) {
        if (halted()) break;
        const { id, columns } = snapshot;
        // An older snapshot must not be applied over a newer one that is still pending.
        if (blocked.has(id)) continue;
        const patch = Object.fromEntries(columns.map((column) => [column, snapshot.before[column]]));
        const done = await send(async () => {
          if (!transport.updateOne) throw new Error('This transport cannot restore updated rows.');
          await transport.updateOne(id, patch);
        }, { table: entry.table, id, action: 'restore' });
        if (done) {
          restored += 1;
          entry.updated.splice(entry.updated.indexOf(snapshot), 1);
        } else blocked.add(id);
      }
    };

    await restore();
    for (const id of [...entry.created].reverse()) {
      if (halted()) break;
      if (await send(() => transport.deleteOne(id), { table: entry.table, id, action: 'delete' })) {
        deleted += 1;
        entry.created.splice(entry.created.lastIndexOf(id), 1);
      }
    }
    // A created row may have held a unique value that a restore needed back.
    if (entry.updated.length && failures.length > before && !halted()) {
      const retried = failures.splice(before).filter((failure) => failure.action === 'delete');
      failures.push(...retried);
      await restore();
    }
    if (entry.updated.length || entry.created.length || entry.unconfirmed) break;
  }

  const pending = remaining.filter((entry) => entry.created.length || entry.updated.length || entry.unconfirmed);
  return {
    complete: !pending.length,
    deleted,
    restored,
    failures,
    remaining: { runId: manifest.runId, tables: pending },
    stopReason
  };
}
