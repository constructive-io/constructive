/**
 * Who speaks in a chat that several agents share.
 *
 * All of a chat's agents answer in one session, so the log says who is speaking
 * where the speaker changes rather than on every message: an entry holds until
 * the next one, and a log without any is a chat with one assistant. The name is
 * stored with the id because it must still read right once the agent is renamed
 * or removed.
 */

import type { TranscriptEvent } from '../transcripts/event';

/** `customType` of the entry that says who speaks from here on. */
export const SPEAKER_TYPE = 'constructive.speaker';

export interface SpeakerDetails {
  /** The agent's registry id; null for the chat's own assistant. */
  agentId: string | null;
  name: string;
  /** When it took over, in ms. A live window and a reloaded one key the same row on it. */
  at: number;
  /** Set on a handoff: who passed the turn on. Absent when the user chose the speaker. */
  handoff?: {
    from: string;
    message: string;
    /** 1 for the first handoff since the user last wrote. */
    count: number;
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Narrow the `details` of a `constructive.speaker` entry. */
export function assertSpeakerDetails(value: unknown): SpeakerDetails {
  const info = isRecord(value) ? value : {};
  if (typeof info.name !== 'string' || info.name.length === 0) {
    throw new TypeError('speaker entry carries no name');
  }
  if (info.agentId !== null && typeof info.agentId !== 'string') {
    throw new TypeError('speaker entry must carry an agentId, or null for the chat\'s own assistant');
  }
  if (typeof info.at !== 'number') throw new TypeError('speaker entry carries no time');
  const speaker = { agentId: info.agentId as string | null, name: info.name, at: info.at };
  if (info.handoff === undefined) return speaker;
  const handoff = isRecord(info.handoff) ? info.handoff : {};
  if (typeof handoff.from !== 'string' || typeof handoff.message !== 'string' || typeof handoff.count !== 'number') {
    throw new TypeError('speaker entry has a handoff without its from, message and count');
  }
  return { ...speaker, handoff: { from: handoff.from, message: handoff.message, count: handoff.count } };
}

/** The pi `custom` message a change of speaker is carried in. The next model reads its text. */
export const speakerMessage = (speaker: SpeakerDetails) => ({
  customType: SPEAKER_TYPE,
  content: speaker.handoff
    ? `${speaker.handoff.from} handed the conversation to ${speaker.name}: ${speaker.handoff.message}`
    : `The user is now talking to ${speaker.name}.`,
  display: true,
  details: speaker
});

/** The speaker an event announces, or null for any other event. */
export const speakerOf = (event: TranscriptEvent): SpeakerDetails | null =>
  event.kind === 'custom' && event.customType === SPEAKER_TYPE ? assertSpeakerDetails(event.details) : null;
