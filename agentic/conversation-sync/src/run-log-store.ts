import {
  type AppendOptions,
  fitRunLogEntry,
  idempotencyKey,
  isPiSessionHeader,
  PI_TRANSCRIPT_FORMAT,
  readAll,
  type RunEventRecord,
  type RunLogAppendStore,
  type RunLogReadStore,
  SUPPORTED_PI_TRANSCRIPT_VERSION,
  type TranscriptEntry,
  wrapEntry,
} from '@agentic-kit/run-log';
import { isSeqConflict } from '@agentic-kit/run-log-client';

import { isPermanentRejectionError } from './sync-status';
import type { SyncWork } from './sync-work';
import type { RemoteRun, RunLogSyncClient } from './types';

export type RunLogStoreClient = Pick<
  RunLogSyncClient,
  'appendEvent' | 'updateRun' | 'getRun' | 'read'
>;

export interface RunLogEventStoreOptions {
  runId: string;
  seq: number;
  seen: Set<string>;
  /** The authorized client for this drain, or null while signed out / paused. */
  client: () => RunLogStoreClient | null;
  canAppend?: () => boolean;
  /** Whether this drain may write. A refused batch is dropped and never retried. */
  admit: () => Promise<boolean>;
  onWritten: () => void;
  /** Optional handler allowing callers to keep draining after a permanent rejection (HTTP 400/413). */
  onRejected?: (error: unknown) => void;
  transcriptFormat?: string;
  transcriptVersion?: number;
}

/**
 * Thrown from `append` while there is no client. The lane keeps its position
 * and retries the same batch on the next drain.
 */
export class RunLogPaused extends Error {
  constructor() {
    super('run log paused: no authorized client');
    this.name = 'RunLogPaused';
  }
}

const MAX_APPEND_ATTEMPTS = 5;

/**
 * `RunLogAppendStore` adapter that serializes appends, fits oversized entries
 * via `@agentic-kit/run-log`'s `fitRunLogEntry`, deduplicates by idempotency key,
 * catches up on `(run_id, seq)` conflicts, and advances `lastEventSeq`.
 */
export class RunLogEventStore implements RunLogAppendStore {
  private readonly options: RunLogEventStoreOptions;
  private readonly transcriptFormat: string;
  private readonly transcriptVersion: number;
  private seq: number;
  private committedSeq: number;
  private readonly seen: Set<string>;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(options: RunLogEventStoreOptions, private readonly work?: SyncWork) {
    this.options = options;
    this.transcriptFormat = options.transcriptFormat ?? PI_TRANSCRIPT_FORMAT;
    this.transcriptVersion = options.transcriptVersion ?? SUPPORTED_PI_TRANSCRIPT_VERSION;
    this.seq = options.seq;
    this.committedSeq = options.seq;
    this.seen = options.seen;
  }

  get lastSeq(): number {
    return this.seq;
  }

  append(
    runId: string,
    entries: readonly TranscriptEntry[],
    options: AppendOptions = {}
  ): Promise<RunEventRecord[]> {
    if (this.options.canAppend?.() === false) return Promise.reject(new RunLogPaused());
    if (this.work) return this.work.run(() => this.enqueue(runId, entries, options));
    return this.enqueue(runId, entries, options);
  }

  private enqueue(
    runId: string,
    entries: readonly TranscriptEntry[],
    options: AppendOptions
  ): Promise<RunEventRecord[]> {
    const run = this.tail.then(() => this.appendBatch(runId, entries, options));
    this.tail = run.catch((): void => {});
    return run;
  }

  private async appendBatch(
    runId: string,
    entries: readonly TranscriptEntry[],
    options: AppendOptions
  ): Promise<RunEventRecord[]> {
    if (runId !== this.options.runId) {
      throw new Error(`run log store for ${this.options.runId} received run ${runId}`);
    }
    const client = this.options.client();
    if (!client) throw new RunLogPaused();

    const fresh = entries.filter((entry) => !this.seen.has(this.keyOf(entry)));
    if (fresh.length === 0) {
      if (this.seq !== this.committedSeq) {
        await client.updateRun(runId, { lastEventSeq: this.seq });
        this.committedSeq = this.seq;
        this.options.onWritten();
      }
      return [];
    }

    if (!(await this.options.admit())) {
      for (const entry of fresh) this.seen.add(this.keyOf(entry));
      return [];
    }

    const written: RunEventRecord[] = [];
    for (const entry of fresh) {
      for (const part of fitRunLogEntry(entry)) {
        const record = await this.appendOne(client, part, options);
        if (record) written.push(record);
        else if (record === false) {
          this.seen.add(this.keyOf(entry));
          break;
        }
      }
    }
    if (this.seq !== this.committedSeq) {
      await client.updateRun(runId, { lastEventSeq: this.seq });
      this.committedSeq = this.seq;
      this.options.onWritten();
    }
    return written;
  }

  private async appendOne(
    client: RunLogStoreClient,
    entry: TranscriptEntry,
    options: AppendOptions
  ): Promise<RunEventRecord | null | false> {
    const { runId } = this.options;
    const key = this.keyOf(entry);
    if (this.seen.has(key)) return null;
    for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt += 1) {
      if (this.seen.has(key)) return null;
      const record = wrapEntry({
        runId,
        seq: this.seq + 1,
        entry,
        recordedAt: recordedAtOf(entry, options),
        transcriptFormat: this.transcriptFormat,
        transcriptVersion: this.transcriptVersion,
      });
      try {
        await client.appendEvent({
          runId,
          seq: record.seq,
          recordedAt: record.recordedAt,
          transcriptFormat: record.transcriptFormat,
          transcriptVersion: record.transcriptVersion,
          entry: record.entry,
        });
      } catch (err) {
        if (isPermanentRejectionError(err)) {
          return this.rejectEntry(key, err);
        }
        if (!isSeqConflict(err)) throw err;
        await this.catchUp(client);
        continue;
      }
      this.seq = record.seq;
      this.seen.add(key);
      return record;
    }
    throw new Error(
      `run ${runId}: seq ${this.seq + 1} still taken after ${MAX_APPEND_ATTEMPTS} attempts`
    );
  }

  private rejectEntry(key: string, error: unknown): false {
    if (!this.options.onRejected) throw error;
    this.seen.add(key);
    this.options.onRejected(error);
    return false;
  }

  private async catchUp(client: RunLogStoreClient): Promise<void> {
    const records = await readAll(client, this.options.runId, { afterSeq: this.seq });
    for (const record of records) {
      this.seen.add(this.keyOf(record.entry));
      this.seq = Math.max(this.seq, record.seq);
    }
  }

  private keyOf(entry: TranscriptEntry): string {
    return idempotencyKey(this.options.runId, entry);
  }
}

function recordedAtOf(entry: TranscriptEntry, options: AppendOptions): string {
  if (typeof entry.timestamp === 'string') return entry.timestamp;
  return options.recordedAt ?? new Date().toISOString();
}

export interface RunLogSeed {
  seq: number;
  seen: Set<string>;
  /** False when the run holds rows and the first one is not the Pi session header. */
  headerFirst: boolean;
}

/** Reads the position and de-duplication set of an adopted run from its existing rows. */
export async function seedRunLogStore(
  client: RunLogReadStore,
  run: Pick<RemoteRun, 'id' | 'lastEventSeq'>
): Promise<RunLogSeed> {
  const records = await readAll(client, run.id);
  const seen = new Set(records.map((record) => idempotencyKey(run.id, record.entry)));
  const seq = records.reduce((max, record) => Math.max(max, record.seq), run.lastEventSeq ?? 0);
  const first = records[0];
  const headerFirst =
    !first || isPiSessionHeader(first.entry as Parameters<typeof isPiSessionHeader>[0]);
  return { seq, seen, headerFirst };
}
