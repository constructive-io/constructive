import type { RunEventRecord } from '../record';
import type { TranscriptUsage } from '../transcripts/event';
import type { PiSessionEntry } from '../transcripts/pi-entry';
import { toPiTranscriptRecords } from '../transcripts/pi-records';
import { type ProjectionOptions, toEvents } from './events';
import { modelKey, projectUsage, type UsageTotals } from './usage';

export type TranscriptStats = {
  userMessages: number;
  /** Model responses: one per assistant message. */
  assistantMessages: number;
  toolCalls: number;
  toolErrors: number;
  compactions: number;
  /** `provider/model`, in the order the chat first used them. */
  models: string[];
  /** Every usage-bearing entry, counted the way run-log metering counts it. */
  usage: Omit<UsageTotals, 'calls'>;
  /** The context size at the last good response. Null before one, or after a compaction. */
  lastContextTokens: number | null;
  startedAt: string | null;
  lastActivityAt: string | null;
};

// pi's own rule (calculateContextTokens): the reported total, else the parts.
function contextTokens(usage: TranscriptUsage | undefined): number | null {
  if (!usage) return null;
  if (usage.totalTokens) return usage.totalTokens;
  const sum =
    (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
  return sum > 0 ? sum : null;
}

/** Counts, models, usage, and times of a chat's records. */
export function statsFromRecords(records: readonly RunEventRecord[],
  options: ProjectionOptions = {}
): TranscriptStats {
  const totals = projectUsage(records, options);
  const stats = {
    userMessages: 0,
    assistantMessages: 0,
    toolCalls: 0,
    toolErrors: 0,
    compactions: 0,
    models: [] as string[],
    lastContextTokens: null as number | null,
  };
  for (const { event } of toEvents(records, options)) {
    switch (event.kind) {
    case 'text':
      if (event.role === 'user') stats.userMessages += 1;
      break;
    case 'model-response': {
      stats.assistantMessages += 1;
      const model = event.provider && event.model ? modelKey(event.provider, event.model) : null;
      if (model && !stats.models.includes(model)) stats.models.push(model);
      // A failed or stopped response reports partial usage, not the context.
      if (event.stopReason !== 'error' && event.stopReason !== 'aborted') {
        stats.lastContextTokens = contextTokens(event.usage) ?? stats.lastContextTokens;
      }
      break;
    }
    case 'tool-call':
      stats.toolCalls += 1;
      break;
    case 'tool-result':
      if (event.failed) stats.toolErrors += 1;
      break;
    case 'summary':
      if (event.reason === 'compaction') {
        stats.compactions += 1;
        stats.lastContextTokens = null;
      }
      break;
    default:
      break;
    }
  }
  let startedAt: string | null = null;
  let lastActivityAt: string | null = null;
  for (const { recordedAt } of records) {
    if (!recordedAt) continue;
    startedAt ??= recordedAt;
    lastActivityAt = recordedAt;
  }
  return {
    ...stats,
    usage: {
      input: totals.input,
      output: totals.output,
      cacheRead: totals.cacheRead,
      cacheWrite: totals.cacheWrite,
      totalTokens: totals.totalTokens,
      cost: totals.cost,
    },
    startedAt,
    lastActivityAt,
  };
}

/** Counts, models, usage, and times of a chat, from its history entries. */
export function transcriptStats(entries: readonly PiSessionEntry[]): TranscriptStats {
  return statsFromRecords(toPiTranscriptRecords(entries));
}
