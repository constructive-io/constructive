import { isPiMessageEntry, type PiSessionEntry, toolCalls } from '../transcripts/pi-entry';

const STOP_ENTRY_TYPE = 'constructive.stop';
const STEER_ENTRY_TYPE = 'constructive.steer';

export interface PiTurnSpan {
  promptEntryId: string;
  assistantEntryId?: string;
  workedMs: number;
  stopped?: true;
}

/** Does the latest conversational message leave the Pi model more work? */
export function turnInProgress(entries: readonly PiSessionEntry[]): boolean {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!isPiMessageEntry(entry)) continue;
    const message = entry.message;
    if (message.role === 'user' || message.role === 'toolResult') return true;
    if (message.role === 'assistant') {
      return message.stopReason ? message.stopReason === 'toolUse' : toolCalls(message).length > 0;
    }
  }
  return false;
}

function customData(entry: PiSessionEntry, type: string): { timestamp?: unknown } | undefined {
  if (entry.type !== 'custom' || entry.customType !== type) return;
  return (entry.data ?? {}) as { timestamp?: unknown };
}

/**
 * Time completed Pi turns from the session's write timestamps. Steered
 * messages stay in the turn they interrupt; a saved stop marks that turn.
 */
export function projectPiTurnSpans(
  entries: readonly PiSessionEntry[],
  options: { lastTurnRunning?: boolean } = {}
): PiTurnSpan[] {
  const steered = new Set<number>();
  for (const entry of entries) {
    const timestamp = customData(entry, STEER_ENTRY_TYPE)?.timestamp;
    if (typeof timestamp === 'number') steered.add(timestamp);
  }

  const spans: PiTurnSpan[] = [];
  let open: { span: PiTurnSpan; startAt: number; endAt: number } | undefined;
  const flush = () => {
    if (open && open.endAt > open.startAt) {
      spans.push({ ...open.span, workedMs: open.endAt - open.startAt });
    }
    open = undefined;
  };
  for (const entry of entries) {
    const message = isPiMessageEntry(entry) ? entry.message : undefined;
    const stamp = Date.parse(entry.timestamp);
    const at = Number.isNaN(stamp) ? message?.timestamp : stamp;
    if (message?.role === 'user' && message.timestamp !== undefined && !steered.has(message.timestamp)) {
      flush();
      if (at === undefined) continue;
      open = { span: { promptEntryId: entry.id, workedMs: 0 }, startAt: at, endAt: at };
      continue;
    }
    if (!open) continue;
    const stopped = customData(entry, STOP_ENTRY_TYPE) !== undefined;
    if ((message || stopped) && at !== undefined && at > open.endAt) open.endAt = at;
    if (stopped) open.span.stopped = true;
    if (
      message?.role === 'assistant' &&
      Array.isArray(message.content) &&
      message.content.some((block) =>
        (block?.type === 'text' && block.text) || (block?.type === 'thinking' && block.thinking)
      )
    ) {
      open.span.assistantEntryId = entry.id;
    }
  }
  if (!options.lastTurnRunning) flush();
  return spans;
}
