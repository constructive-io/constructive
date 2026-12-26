import type { PlannedRow } from './plan';
import { delay, sendWithRetry } from './retry';
import type { DuplicateMode, FailedRow, ImportTable, MatchKeySpec } from './types';

type Values = Record<string, unknown>;
type BulkCount = { affectedCount?: number };

export interface BulkWriteTransport {
  createOne(values: Values): Promise<unknown>;
  bulkCreate?(input: {
    values: Values[];
    onConflict?: { constraint: string; action: 'IGNORE' };
  }): Promise<BulkCount>;
  bulkUpsert?(input: {
    values: Values[];
    onConflict: { constraint: string; updateColumns: string[] };
  }): Promise<BulkCount & { addedCount?: number; updatedCount?: number }>;
  findByMatchKey?(keyValues: Values): Promise<string | null>;
  updateOne?(id: string, values: Values): Promise<unknown>;
}

export type WriteErrorKind = 'rate_limit' | 'unconfirmed' | 'fatal' | 'row_error' | 'not_sent';
export type ClassifiedError = { kind: WriteErrorKind; message: string; retryAfterMs?: number };

export type WriteResult = {
  added: number;
  updated: number;
  skipped: number;
  failures: FailedRow[];
  notSent: number;
  stopReason: string | null;
};

/** Receives what a run wrote, so that it can be undone. */
export type WriteJournal = {
  /** Return an existing row by id, keyed like the values that `updateOne` accepts. */
  readRow?: (id: string) => Promise<Values | null>;
  created(id: string, row?: PlannedRow): void;
  updated(id: string, before: Values, columns: string[], row: PlannedRow): void;
  /** An existing row was kept for this file row. */
  matched(id: string, row: PlannedRow): void;
  /** Writes that may have committed without a known id. */
  unconfirmed(rows: number): void;
};

export type WriteProgress = Pick<WriteResult, 'added' | 'updated' | 'skipped'> & {
  done: number;
  total: number;
  failed: number;
};

export type WriteOptions = {
  duplicateMode?: DuplicateMode;
  matchKey?: MatchKeySpec;
  updateColumns?: readonly string[];
  ownerValues?: Values;
  batchRows?: number;
  batchBytes?: number;
  concurrency?: number;
  signal?: AbortSignal;
  maxRateLimitRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  classifyError?: (error: unknown) => ClassifiedError;
  onProgress?: (progress: WriteProgress) => void;
  onRateLimitWait?: (ms: number) => void;
};

const BATCH_ROWS = 200;
const BATCH_BYTES = 900_000;
const UNCONFIRMED = 'The server did not confirm this row. Check the table before you import it again.';
const UNTRACKED = 'The transport did not return the id of every new row, so this import cannot be fully rolled back.';
const DUPLICATE = /duplicate key|violates unique constraint|\b(?:UNIQUE_VIOLATION|23505)\b/i;

function errorParts(error: unknown): Values[] {
  if (!error || typeof error !== 'object') return [];
  const seen = new Set<object>();
  const parts: Values[] = [];
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    const part = value as Values;
    parts.push(part);
    for (const name of ['extensions', 'response', 'data', 'cause', 'originalError']) visit(part[name]);
    if (Array.isArray(part.errors)) part.errors.forEach(visit);
  };
  visit(error);
  return parts;
}

function duplicateError(error: unknown, message: string): boolean {
  return DUPLICATE.test(message)
    || errorParts(error).some(({ code, message }) => DUPLICATE.test(String(code ?? '')) || DUPLICATE.test(String(message ?? '')));
}

export function defaultClassifyError(error: unknown): ClassifiedError {
  const parts = errorParts(error);
  const messages = parts.flatMap(({ message }) => typeof message === 'string' && message ? [message] : []);
  const codes = parts.flatMap(({ code, name }) => [code, name]).filter((code) => typeof code === 'string').join(' ');
  const message = [...new Set(messages)].join('; ') || (typeof error === 'string' ? error : 'The request failed.');
  const status = parts.flatMap((part) => [part.status, part.statusCode, part.httpStatus].map(Number));
  const details = `${codes} ${message}`;
  if (status.includes(429) || /\b(?:429|RATE_LIMITED|TOO_MANY_REQUESTS)\b/i.test(details)) {
    const retryAfterMs = parts.map((part) => part.retryAfterMs).find(
      (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
    );
    return { kind: 'rate_limit', message, ...(retryAfterMs !== undefined ? { retryAfterMs } : {}) };
  }
  if (status.some((code) => code >= 500 && code < 600)
    || /\b(?:HTTP\s+5\d\d|UNCONFIRMED|ECONNRESET|ETIMEDOUT|ECONNREFUSED|INTERNAL_SERVER_ERROR)\b|failed to fetch|fetch failed/i.test(details)) {
    return { kind: 'unconfirmed', message };
  }
  if (status.includes(401) || status.includes(403)
    || /\b(?:UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|ACCESS_SUSPENDED|42501)\b|jwt expired|permission denied/i.test(details)) {
    return { kind: 'fatal', message };
  }
  if (duplicateError(error, message)) return { kind: 'row_error', message: DUPLICATE.test(message) ? message : 'This record already exists.' };
  return { kind: 'row_error', message };
}

export function refusalReason(message: string, table: ImportTable): string {
  const duplicate = /duplicate key value violates unique constraint "([^"]+)"/i.exec(message);
  if (duplicate) {
    const name = duplicate[1];
    const columns = table.uniqueConstraints?.find((constraint) => constraint.name === name)?.columns;
    const field = columns?.length === 1
      ? table.fields.find((field) => field.name === columns[0])
      : !columns && table.fields.find((field) =>
        name.includes(`_${field.name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}_`)
      );
    return field ? `A record with this ${field.label.toLowerCase()} already exists.` : 'This record already exists.';
  }
  if (DUPLICATE.test(message)) return 'This record already exists.';
  if (/violates (not-null|check) constraint/i.test(message)) return 'The database refused a value of this row.';
  return message;
}

function positive(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value!)) : fallback;
}

function batches<T>(
  rows: readonly T[],
  valuesOf: (row: T) => Values,
  { maxRows, maxBytes }: { maxRows?: number; maxBytes?: number }
): T[][] {
  const rowLimit = positive(maxRows, BATCH_ROWS);
  const byteLimit = positive(maxBytes, BATCH_BYTES);
  const encoder = new TextEncoder();
  const out: T[][] = [];
  let batch: T[] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(valuesOf(row))).length + 100;
    if (batch.length && (batch.length >= rowLimit || bytes + size > byteLimit)) {
      out.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(row);
    bytes += size;
  }
  if (batch.length) out.push(batch);
  return out;
}

export function buildBatches(
  rows: readonly PlannedRow[],
  options: { maxRows?: number; maxBytes?: number } = {}
): PlannedRow[][] {
  return batches(rows, (row) => row.values, options);
}

type PreparedRow = { row: PlannedRow; values: Values; key: Values | null; columns: string[] };

export async function writeRows(
  transport: BulkWriteTransport,
  table: ImportTable,
  rows: readonly PlannedRow[],
  options: WriteOptions = {},
  journal?: WriteJournal
): Promise<WriteResult> {
  const {
    duplicateMode = 'fail', matchKey, updateColumns, ownerValues = {}, concurrency, signal,
    maxRateLimitRetries = 5, baseBackoffMs = 500, maxBackoffMs = 30_000, sleep = delay,
    classifyError = defaultClassifyError, onProgress, onRateLimitWait
  } = options;
  const failures: FailedRow[] = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let stopped = false;
  let stopReason: string | null = null;
  const keyColumns = [...new Set(matchKey?.columns ?? [])];
  const constraint = matchKey?.constraint || table.uniqueConstraints?.find(
    (candidate) => candidate.columns.length === keyColumns.length
      && candidate.columns.every((column) => keyColumns.includes(column))
  )?.name;
  const protectedColumns = new Set([
    ...keyColumns, ...table.ownerFields, ...Object.keys(ownerValues),
    ...table.fields.filter((field) => field.primaryKey).map((field) => field.name),
    ...table.uniqueConstraints?.filter((candidate) => candidate.isPrimary).flatMap((candidate) => candidate.columns) ?? []
  ]);
  const canFallbackUpsert = Boolean(transport.findByMatchKey && transport.updateOne && (!journal || journal.readRow));
  // A bulk upsert reports neither new ids nor previous values, so tracked runs update row by row.
  const canBulkUpsert = Boolean(!journal && transport.bulkUpsert && constraint);
  const canBulkIgnore = Boolean(transport.bulkCreate && constraint);
  const halted = () => stopped || signal?.aborted;
  const done = () => added + updated + skipped + failures.length;
  const report = () => onProgress?.({ added, updated, skipped, done: done(), failed: failures.length, total: rows.length });
  const fail = (row: PlannedRow, reason: string, column = '') => failures.push({ row: row.row, cells: row.cells, column, reason });
  const stop = (reason: string | null) => {
    stopped = true;
    stopReason ??= reason;
  };
  const attempt = <T>(send: () => Promise<T>) => sendWithRetry(send, {
    maxRateLimitRetries, baseBackoffMs, maxBackoffMs, sleep, classifyError, onRateLimitWait, halted, signal
  });
  const track = (id: unknown, row?: PlannedRow) => {
    if (typeof id !== 'string' || !id) return false;
    journal!.created(id, row);
    return true;
  };
  const untracked = (count: number) => {
    journal!.unconfirmed(count);
    stop(UNTRACKED);
  };

  function failAttempt(group: readonly PreparedRow[], error: ClassifiedError) {
    if (error.kind === 'not_sent') {
      stop(error.message || null);
      return;
    }
    const reason = error.kind === 'unconfirmed' ? UNCONFIRMED : refusalReason(error.message, table);
    if (error.kind !== 'row_error') stop(reason);
    group.forEach(({ row }) => fail(row, reason));
    report();
  }

  async function writeOne(prepared: PreparedRow) {
    const { row, key, values, columns } = prepared;
    const group = [prepared];
    const insertOrIgnore = duplicateMode === 'skip' || (duplicateMode === 'upsert' && !columns.length);
    const lookup = transport.findByMatchKey && key ? () => transport.findByMatchKey!(key) : null;
    const update = async (id: string) => {
      const patch = Object.fromEntries(columns.map((column) => [column, values[column]]));
      let before: Values | null = null;
      if (journal) {
        const read = await attempt(() => journal.readRow!(id));
        if (read.ok === false) return failAttempt(group, read.error);
        before = read.value;
        if (!before || !columns.every((column) => Object.hasOwn(before!, column) && before![column] !== undefined)) {
          fail(row, 'The current values of this record could not be read, so it was not updated.');
          return;
        }
      }
      const result = await attempt(() => transport.updateOne!(id, patch));
      if (before && (result.ok === true || result.error.kind === 'unconfirmed')) journal!.updated(id, before, columns, row);
      if (result.ok === false) failAttempt(group, result.error);
      else updated += 1;
    };
    if (duplicateMode === 'upsert' && !insertOrIgnore && (!lookup || !canFallbackUpsert)) {
      fail(row, 'This transport cannot upsert this row individually.');
      return;
    }
    if (duplicateMode !== 'fail' && lookup) {
      const found = await attempt(lookup);
      if (found.ok === false) return failAttempt(group, found.error);
      if (found.value !== null) {
        if (insertOrIgnore) {
          skipped += 1;
          journal?.matched(found.value, row);
        } else await update(found.value);
        return;
      }
    }
    const created = await attempt(() => transport.createOne(values));
    if (created.ok === true) {
      added += 1;
      if (journal && !track(created.value, row)) untracked(1);
      return;
    }
    if (created.error.kind === 'row_error' && duplicateError(created.cause, created.error.message)) {
      if (insertOrIgnore) {
        skipped += 1;
        return;
      }
      if (duplicateMode === 'upsert' && lookup) {
        const found = await attempt(lookup);
        if (found.ok === false) return failAttempt(group, found.error);
        if (found.value !== null) return update(found.value);
      }
    }
    if (created.error.kind === 'unconfirmed') journal?.unconfirmed(1);
    failAttempt(group, created.error);
  }

  async function individually(group: readonly PreparedRow[]) {
    // Keyed writes stay ordered so a duplicate later in the file sees the earlier write.
    const workers = duplicateMode === 'fail' ? positive(concurrency, 4) : 1;
    let next = 0;
    const work = async () => {
      while (next < group.length && !halted()) {
        await writeOne(group[next++]);
        report();
      }
    };
    await Promise.all(Array.from({ length: Math.min(workers, group.length) }, work));
  }

  async function bulk(group: readonly PreparedRow[]) {
    const values = group.map((row) => row.values);
    const columns = group[0].columns;
    const upsert = duplicateMode === 'upsert' && columns.length > 0 && canBulkUpsert;
    const ignore = (duplicateMode === 'skip' || (duplicateMode === 'upsert' && !columns.length)) && canBulkIgnore;
    const create = duplicateMode === 'fail' && transport.bulkCreate;
    if (!upsert && !ignore && !create) return individually(group);
    const result = await attempt(() => upsert
      ? transport.bulkUpsert!({ values, onConflict: { constraint: constraint!, updateColumns: columns } })
      : transport.bulkCreate!({ values, ...(ignore ? { onConflict: { constraint: constraint!, action: 'IGNORE' } } : {}) })
    );
    if (result.ok === false) {
      if (result.error.kind === 'row_error') return individually(group);
      if (result.error.kind === 'unconfirmed') journal?.unconfirmed(group.length);
      return failAttempt(group, result.error);
    }

    const ids = journal ? (result.value as { ids?: unknown }).ids : undefined;
    const newIds: unknown[] = Array.isArray(ids) ? ids : [];
    const count = result.value.affectedCount
      ?? (!ignore ? group.length : Array.isArray(ids) ? ids.length : Number.NaN);
    if (!Number.isInteger(count) || count < 0 || count > group.length || (!ignore && count !== group.length)) {
      const tracked = newIds.filter((id) => track(id)).length;
      journal?.unconfirmed(Math.max(0, group.length - tracked));
      return failAttempt(group, { kind: 'unconfirmed', message: UNCONFIRMED });
    }
    if (upsert) {
      const { addedCount, updatedCount } = result.value as { addedCount?: number; updatedCount?: number };
      if (addedCount !== undefined || updatedCount !== undefined) {
        const inserts = addedCount ?? count - updatedCount!;
        const updates = updatedCount ?? count - addedCount!;
        if (![inserts, updates].every((n) => Number.isInteger(n) && n >= 0) || inserts + updates !== count) {
          return failAttempt(group, { kind: 'unconfirmed', message: UNCONFIRMED });
        }
        added += inserts;
        updated += updates;
      } else updated += count;
    } else {
      added += count;
      if (ignore) skipped += group.length - count;
      if (journal) {
        // Ids follow request order; skipped rows leave no way to pair them.
        const paired = newIds.length === group.length;
        const tracked = newIds.filter((id, index) => track(id, paired ? group[index].row : undefined)).length;
        if (tracked !== count) untracked(Math.max(0, count - tracked));
      }
    }
    report();
  }

  report();
  if (rows.length && !halted() && duplicateMode === 'upsert' && !keyColumns.length) {
    stop('Choose match-key columns before running an upsert.');
  }
  if (!halted()) {
    const queue = rows.flatMap((row): PreparedRow[] => {
      if (row.problems.length) {
        const [problem] = row.problems;
        fail(row, problem.reason, problem.column);
        return [];
      }
      const values = { ...row.values, ...ownerValues };
      const key = keyColumns.length && keyColumns.every((column) => Object.hasOwn(values, column) && values[column] != null)
        ? Object.fromEntries(keyColumns.map((column) => [column, values[column]]))
        : null;
      if (duplicateMode === 'upsert' && !key) {
        fail(row, 'A value is missing for the upsert match key.');
        return [];
      }
      const columns = duplicateMode === 'upsert'
        ? [...new Set(updateColumns ?? Object.keys(row.values))].filter(
          (name) => Object.hasOwn(row.values, name) && row.values[name] !== undefined && !protectedColumns.has(name)
        ).sort()
        : [];
      return [{ row, values, key, columns }];
    });
    if (failures.length) report();
    if (duplicateMode === 'upsert' && !canFallbackUpsert && !canBulkUpsert
      && queue.length && queue.every(({ columns }) => columns.length)) {
      stop('This transport does not support upsert for the chosen match key.');
    }
    if (duplicateMode === 'fail' && !transport.bulkCreate) await individually(queue);
    else {
      for (const batch of batches(queue, (row) => row.values, { maxRows: options.batchRows, maxBytes: options.batchBytes })) {
        if (halted()) break;
        // Sparse rows must not share a bulk update that would clear an omitted value.
        let start = 0;
        while (start < batch.length && !halted()) {
          let end = start;
          const signature = JSON.stringify(batch[start].columns);
          const uniqueMatchKeys = duplicateMode === 'upsert' && canBulkUpsert && batch[start].columns.length
            ? new Set<string>() : null;
          while (end < batch.length && JSON.stringify(batch[end].columns) === signature) {
            if (uniqueMatchKeys) {
              const key = JSON.stringify(batch[end].key);
              if (uniqueMatchKeys.has(key)) break;
              uniqueMatchKeys.add(key);
            }
            end += 1;
          }
          await bulk(batch.slice(start, end));
          start = end;
        }
      }
    }
  }
  failures.sort((left, right) => left.row - right.row);
  return { added, updated, skipped, failures, notSent: rows.length - done(), stopReason };
}
