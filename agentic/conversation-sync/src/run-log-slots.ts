import type { RunStatus } from '@agentic-kit/run-log-client';

import type { RunLogEventStore } from './run-log-store';
import { assertNever } from './types';

/** Structural handle to a session's run-log drain lane (e.g. `@agentic-kit/pi`'s `RunLogExtension`). */
export interface RunLogLane {
  flush(): Promise<void>;
}

/** Returned by `RunLogWriter.open` to compose a session's run-log mirror. */
export interface OpenedRunLog {
  runId: string;
  store: RunLogEventStore;
  transcriptVersion: number;
  onError: (err: unknown) => void;
}

/** The run that an open session mirrors into. */
export interface OpenRun {
  runId: string;
  /** The thread the run hangs off, so the lane's thread. */
  threadId: string;
  status: RunStatus;
  store: RunLogEventStore;
  lane?: RunLogLane;
  /** True while the run executes elsewhere: batches are dropped until placed `local` again. */
  handedOff: boolean;
  /** The placement read that opens the current turn; drains wait for it. */
  turn?: Promise<void>;
  reportedHandoff: boolean;
  warnedFailure: boolean;
  skippedEntry: boolean;
  error?: string;
}

type Turn = { turn: boolean; reopen: boolean };

export type SlotState =
  | { kind: 'idle' }
  | { kind: 'opening'; opened: Promise<OpenedRunLog | null> }
  | ({ kind: 'open'; run: OpenRun } & Turn)
  | ({ kind: 'bare' } & Turn)
  | { kind: 'parking'; run: OpenRun };

/** `degraded`: a failure was reported, so the next written batch reports idle. */
export type Slot = SlotState & { degraded: boolean };

const IDLE: Slot = { kind: 'idle', degraded: false };

/** The slot of every conversation, in one map. An absent entry is idle and not degraded. */
export class ChatSlots {
  private slots = new Map<string, Slot>();

  get(chatId: string): Slot {
    return this.slots.get(chatId) ?? IDLE;
  }

  set(chatId: string, slot: Slot): void {
    if (slot.kind === 'idle' && !slot.degraded) this.slots.delete(chatId);
    else this.slots.set(chatId, slot);
  }

  /** Moves the conversation to a new state and preserves its `degraded` mark. */
  moveTo(chatId: string, state: SlotState): void {
    this.set(chatId, { ...state, degraded: this.get(chatId).degraded });
  }

  /** Returns whether the `degraded` mark changed. */
  setDegraded(chatId: string, degraded: boolean): boolean {
    const slot = this.get(chatId);
    if (slot.degraded === degraded) return false;
    this.set(chatId, { ...slot, degraded });
    return true;
  }

  openChats(): string[] {
    return [...this.slots].filter(([, slot]) => slot.kind === 'open').map(([chatId]) => chatId);
  }
}

export const BARE_SESSION: SlotState = { kind: 'bare', turn: false, reopen: false };

export function openSession(run: OpenRun): SlotState {
  return { kind: 'open', run, turn: false, reopen: false };
}

/** The run of an open session; only an open session writes run rows. */
export function openRun(slot: Slot): OpenRun | undefined {
  switch (slot.kind) {
    case 'open':
      return slot.run;
    case 'idle':
    case 'opening':
    case 'bare':
    case 'parking':
      return undefined;
    default:
      return assertNever(slot);
  }
}

/** The thread a slot's session mirrors into; undefined for a session with no lane. */
export function laneOf(state: SlotState): string | undefined {
  return state.kind === 'open' ? state.run.threadId : undefined;
}

/** The next slot, and whether the session must close now to reopen on the conversation's thread. */
export interface SlotMove {
  slot: Slot;
  close: boolean;
}

/** A turn started or settled in the session. A session owed a close settles into it. */
export function afterTurn(slot: Slot, running: boolean): SlotMove {
  switch (slot.kind) {
    case 'open':
    case 'bare':
      if (running) return { slot: { ...slot, turn: true }, close: false };
      return { slot: { ...slot, turn: false, reopen: false }, close: slot.reopen };
    case 'idle':
    case 'opening':
    case 'parking':
      return { slot, close: false };
    default:
      return assertNever(slot);
  }
}

/**
 * The conversation's link changed. A session whose lane is not on `laneThread`
 * closes immediately if idle, or once its current turn settles.
 */
export function afterLinkChange(slot: Slot, laneThread: string | undefined): SlotMove {
  switch (slot.kind) {
    case 'open':
    case 'bare':
      if (laneOf(slot) === laneThread) return { slot, close: false };
      return slot.turn ? { slot: { ...slot, reopen: true }, close: false } : { slot, close: true };
    case 'idle':
    case 'opening':
    case 'parking':
      return { slot, close: false };
    default:
      return assertNever(slot);
  }
}
