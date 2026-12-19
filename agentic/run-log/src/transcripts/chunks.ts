import type { RunEventRecord } from '../record';
import { assertTranscriptEntry, type TranscriptEntry } from './entry';

export const RUN_LOG_ENTRY_BYTES = 64 * 1024;
export const CHUNK_TYPE = 'desktop.transport.chunk';
export const REFERENCE_TYPE = 'desktop.transport.reference';

// Allow for JSON escaping in both the entry and its GraphQL request envelope.
const CHUNK_CHARACTERS = 4_000;

function utf8Bytes(value: string): number {
  let bytes = value.length;
  for (let i = 0; i < value.length; i++) {
    const point = value.codePointAt(i)!;
    if (point > 0xffff) {
      bytes += 2;
      i++;
    } else if (point >= 0x800) bytes += 2;
    else if (point >= 0x80) bytes += 1;
  }
  return bytes;
}

// The reference commits the logical entry only after every chunk has landed.
export function fitRunLogEntry(entry: TranscriptEntry): TranscriptEntry[] {
  const json = JSON.stringify(entry);
  if (utf8Bytes(JSON.stringify(json)) <= RUN_LOG_ENTRY_BYTES) return [entry];
  if (typeof entry.id !== 'string') throw new Error('Oversized run-log entry has no id');
  const chunks: TranscriptEntry[] = [];
  for (let offset = 0; offset < json.length; ) {
    let end = Math.min(offset + CHUNK_CHARACTERS, json.length);
    const last = json.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end--;
    chunks.push({
      type: 'custom',
      id: `${entry.id}:chunk:${chunks.length}`,
      parentId: null,
      timestamp: entry.timestamp,
      customType: CHUNK_TYPE,
      data: {
        entryId: entry.id,
        index: chunks.length,
        text: json.slice(offset, end),
      },
    });
    offset = end;
  }
  const reference = {
    type: 'custom',
    id: entry.id,
    parentId: entry.parentId,
    timestamp: entry.timestamp,
    customType: REFERENCE_TYPE,
    data: { chunks: chunks.length },
  };
  const fitted = [...chunks, reference];
  if (fitted.some((part) => utf8Bytes(JSON.stringify(part)) > RUN_LOG_ENTRY_BYTES)) {
    throw new Error('Run-log transport metadata exceeds entry limit');
  }
  return fitted;
}

export class IncompleteRunLogEntry extends Error {}

export function isTransportEntry(entry: TranscriptEntry): boolean {
  return (
    entry.type === 'custom' &&
    (entry.customType === CHUNK_TYPE || entry.customType === REFERENCE_TYPE)
  );
}

/** Decode physical records in order, retaining uncommitted chunks between pages. */
export class RunLogReassembler {
  private readonly pending = new Map<string, Map<number, string>>();

  push(record: RunEventRecord): RunEventRecord | undefined {
    const entry = record.entry;
    if (!isTransportEntry(entry)) return record;

    const data = entry.data as Record<string, unknown> | undefined;
    const keyFor = (id: unknown) =>
      JSON.stringify([record.runId, record.transcriptFormat, record.transcriptVersion, id]);
    if (entry.customType === CHUNK_TYPE) {
      if (
        typeof data?.entryId !== 'string' ||
        !Number.isSafeInteger(data.index) ||
        (data.index as number) < 0 ||
        typeof data.text !== 'string'
      ) {
        throw new Error('Invalid run-log chunk');
      }
      const key = keyFor(data.entryId);
      const upload = this.pending.get(key) ?? new Map<number, string>();
      upload.set(data.index as number, data.text);
      this.pending.set(key, upload);
      return undefined;
    }
    const key = keyFor(entry.id);
    const upload = this.pending.get(key);
    const count = data?.chunks;
    if (
      !upload ||
      !Number.isSafeInteger(count) ||
      (count as number) < 1 ||
      upload.size !== count
    )
      throw new IncompleteRunLogEntry(`Incomplete run-log entry ${entry.id}`);
    const parts: string[] = [];
    for (let index = 0; index < (count as number); index++) {
      const part = upload.get(index);
      if (part === undefined) throw new Error(`Missing run-log chunk ${entry.id}:${index}`);
      parts.push(part);
    }
    const restored = assertTranscriptEntry(JSON.parse(parts.join('')));
    if (restored.id !== entry.id || isTransportEntry(restored)) {
      throw new Error(`Invalid reconstructed run-log entry ${entry.id}`);
    }
    this.pending.delete(key);
    return { ...record, entry: restored };
  }
}

/** Reconstruct committed entries in log order. Uncommitted chunks are omitted. */
export function reassembleRunLog(records: readonly RunEventRecord[]): RunEventRecord[] {
  const decoder = new RunLogReassembler();
  const result: RunEventRecord[] = [];
  for (const record of records) {
    const decoded = decoder.push(record);
    if (decoded) result.push(decoded);
  }
  return result;
}
