import { isPiMessageEntry, type PiContent, type PiSessionEntry } from './pi-entry';

export type RawRow = {
  /** Unique within the list, and stable across reloads of the same chat. */
  key: string;
  id: string;
  /** The message role or the entry type, e.g. `assistant`, `toolResult · bash`, `compaction`. */
  label: string;
  at: string | null;
  entry: PiSessionEntry;
};

function entryLabel(entry: PiSessionEntry): string {
  if (isPiMessageEntry(entry)) {
    const { message } = entry;
    if (message.role === 'toolResult') return `toolResult · ${message.toolName}`;
    if (message.role === 'custom') return `custom · ${message.customType}`;
    return message.role;
  }
  const { customType } = entry as { customType?: unknown };
  return typeof customType === 'string' ? `${entry.type} · ${customType}` : entry.type;
}

/** One row per history entry, in history order, carrying its entry. */
export function rawRows(entries: readonly PiSessionEntry[]): RawRow[] {
  return entries.map((entry, index) => ({
    // The position keeps the key unique when an old session's entry has no id.
    key: `${index}:${entry.id ?? ''}`,
    id: entry.id ?? '',
    label: entryLabel(entry),
    at: entry.timestamp ?? null,
    entry,
  }));
}

function withoutData(block: PiContent): PiContent {
  if (block.type !== 'image') return block;
  return { ...block, data: `<base64, ${block.data.length} bytes omitted>` };
}

// Base64 images make the raw view and its IPC payload huge and are unreadable
// as JSON, so the view gets a placeholder that keeps the size.
export function withoutImageData(entries: readonly PiSessionEntry[]): PiSessionEntry[] {
  return entries.map((entry) => {
    if (!isPiMessageEntry(entry) || !('content' in entry.message)) return entry;
    const { content } = entry.message;
    if (!Array.isArray(content) || !content.some((block) => block.type === 'image')) return entry;
    return { ...entry, message: { ...entry.message, content: content.map(withoutData) } };
  });
}
