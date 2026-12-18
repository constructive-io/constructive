import type { RunEventRecord } from '../record';
import { PI_TRANSCRIPT_FORMAT, SUPPORTED_PI_TRANSCRIPT_VERSION } from './format';
import type { PiSessionEntry } from './pi-entry';

// The run-log projectors read records, so a chat's entries are wrapped in the
// order its history holds them. A history never holds the session header:
// each history source drops it. The records are built directly, not with
// `wrapEntry`: that one rejects an entry without an id or a parent, and an old
// session file that the chat still shows must still give a transcript.
export function toPiTranscriptRecords(entries: readonly PiSessionEntry[]): RunEventRecord[] {
  return entries.map((entry, index) => ({
    runId: 'transcript',
    seq: index + 1,
    recordedAt: entry.timestamp ?? '',
    transcriptFormat: PI_TRANSCRIPT_FORMAT,
    transcriptVersion: SUPPORTED_PI_TRANSCRIPT_VERSION,
    entry,
  }));
}
