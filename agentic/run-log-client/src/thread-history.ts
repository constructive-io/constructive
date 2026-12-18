import {
  assertTranscriptFormat,
  isPiMessageEntry,
  isPiSessionHeader,
  PI_TRANSCRIPT_FORMAT,
  type PiSessionEntry,
  readAll,
  reassembleRunLog,
  type RunEventRecord,
  type RunLogReadStore,
  START,
} from '@agentic-kit/run-log';

import { DEFAULT_READ_LIMIT } from './client';
import { withReassembledRunLog } from './reassembled-log';

export interface ThreadHistoryCursor {
  runId: string;
  seq: number;
  turnStartedAt?: number;
}

export interface ThreadHistoryOptions {
  /** Events per read, including when reassembling chunks. Defaults to 200. */
  pageSize?: number;
}

/** Read the complete logs of runs selected by the caller, oldest run first. */
export async function readThreadLogs(
  source: RunLogReadStore,
  runs: readonly { id: string }[],
  { pageSize = DEFAULT_READ_LIMIT }: ThreadHistoryOptions = {}
): Promise<{ logs: RunEventRecord[][]; cursor: ThreadHistoryCursor | null }> {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError('thread history pageSize must be a positive integer');
  }
  const logicalSource = withReassembledRunLog(source);
  const logs = await Promise.all(runs.map(({ id }) => readAll(logicalSource, id, START, pageSize)));
  const newest = runs.at(-1);
  if (!newest) return { logs, cursor: null };

  const log = logs[logs.length - 1];
  const at = lastPromptAt(log);
  return {
    logs,
    cursor: {
      runId: newest.id,
      seq: log.at(-1)?.seq ?? 0,
      ...(at === undefined ? {} : { turnStartedAt: at }),
    },
  };
}

function lastPromptAt(log: readonly RunEventRecord[]): number | undefined {
  for (let i = log.length - 1; i >= 0; i--) {
    const { entry: raw, transcriptFormat } = log[i];
    if (transcriptFormat !== PI_TRANSCRIPT_FORMAT) continue;
    const entry = raw as PiSessionEntry;
    if (!isPiMessageEntry(entry) || entry.message.role !== 'user') continue;
    const at = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
    return Number.isNaN(at) ? undefined : at;
  }
}

/**
 * Reconstruct a Pi thread's session body, keeping the first copy of a mirrored
 * entry and omitting every header, including those written on reattachment.
 * Entries without an ID cannot be deduplicated.
 */
export function threadEntries(logs: readonly (readonly RunEventRecord[])[]): PiSessionEntry[] {
  const seen = new Set<string>();
  const entries: PiSessionEntry[] = [];
  for (const log of logs) {
    assertTranscriptFormat(log, PI_TRANSCRIPT_FORMAT);
    for (const record of reassembleRunLog(log)) {
      const entry = record.entry as PiSessionEntry;
      if (isPiSessionHeader(entry)) continue;
      if (typeof entry.id === 'string' && entry.id !== '') {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
      }
      entries.push(entry);
    }
  }
  return entries;
}
