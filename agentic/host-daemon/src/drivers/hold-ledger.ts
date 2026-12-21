// Epoch-fenced, `same_input`-verified, at-most-once HoldLedger.
//
// Hardens interactive approval queues (`ConfirmQueue`, `HostApprovalGate`)
// against concurrent multi-device clicks, input tampering between approval and
// execution, and host restarts/crashes where an in-flight external side effect's
// outcome is unknown.

import crypto from 'node:crypto';

import type { ToolEffectClass } from './types.js';

/**
 * Canonical warning recorded when a host restarts or crashes while an external
 * side-effect tool call was in flight (`UNKNOWN_OUTCOME` invariant).
 */
export const UNKNOWN_OUTCOME_MESSAGE =
  'Tool execution interrupted by a host restart or crash; outcome unknown. Do not assume it did not run or automatically repeat it.';

export type HoldStatus = 'pending' | 'resolved' | 'claimed' | 'cancelled';

export type HoldAnswer = {
  approved: boolean;
  reason?: string;
};

export type OpenHoldInput = {
  /** Unique hold identifier (e.g. approval requestId or toolCallId). */
  id: string;
  /** Deterministic idempotency/recovery key (defaults to `id`). */
  key?: string;
  /** Owning chat identifier, used by `cancelChat`. */
  chatId: string;
  /** Exact tool input presented to the approver; snapshotted immutably. */
  input: unknown;
  /** Side-effect classification (defaults to `'external'`). */
  effectClass?: ToolEffectClass;
  /** Optional host metadata (e.g. toolName, desktopOnly). */
  meta?: Record<string, unknown>;
};

export type HoldRecord<TAnswer extends HoldAnswer = HoldAnswer> = {
  readonly id: string;
  readonly key: string;
  readonly chatId: string;
  readonly epoch: number;
  readonly effectClass: ToolEffectClass;
  readonly input: unknown;
  readonly status: HoldStatus;
  readonly createdAt: number;
  readonly resolvedAt?: number;
  readonly claimedAt?: number;
  readonly cancelledAt?: number;
  readonly cancelReason?: string;
  readonly answer?: TAnswer;
  readonly meta?: Record<string, unknown>;
};

export type HoldClaimDenialReason =
  | 'not_found'
  | 'not_resolved'
  | 'already_claimed'
  | 'cancelled'
  | 'epoch_mismatch'
  | 'not_approved'
  | 'input_mismatch';

export type HoldClaimResult<TAnswer extends HoldAnswer = HoldAnswer> =
  | { readonly ok: true; readonly hold: HoldRecord<TAnswer>; readonly answer: TAnswer }
  | {
      readonly ok: false;
      readonly reason: HoldClaimDenialReason;
      readonly hold?: HoldRecord<TAnswer>;
    };

export type RecoveryKeyInput = {
  sessionId: string;
  epoch: number;
  turnId: string;
  callId: string;
  blockIndex?: number;
};

export type HoldLedgerOptions = {
  /** Starting epoch (defaults to `1`). */
  initialEpoch?: number;
  /** Injectable clock for deterministic tests (defaults to `Date.now`). */
  now?: () => number;
};

export type HoldLedgerSnapshot<TAnswer extends HoldAnswer = HoldAnswer> = {
  epoch: number;
  holds: HoldRecord<TAnswer>[];
};

type MutableHoldRecord<TAnswer extends HoldAnswer> = {
  id: string;
  key: string;
  chatId: string;
  epoch: number;
  effectClass: ToolEffectClass;
  input: unknown;
  status: HoldStatus;
  createdAt: number;
  resolvedAt?: number;
  claimedAt?: number;
  cancelledAt?: number;
  cancelReason?: string;
  answer?: TAnswer;
  meta?: Record<string, unknown>;
};

function cloneValue(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    seen.set(value, out);
    for (const item of value) {
      out.push(cloneValue(item, seen));
    }
    return out;
  }
  const out: Record<string, unknown> = {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = cloneValue(v, seen);
    }
  }
  return out;
}

/**
 * Canonical JSON-compatible deep equality for verifying that the tool input
 * presented at claim/execution time matches the exact input the user approved.
 * Object key insertion order and omitted/`undefined` properties are normalized.
 */
export function sameInput(a: unknown, b: unknown): boolean {
  return sameInputInner(a, b, new Set(), new Set());
}

function sameInputInner(a: unknown, b: unknown, seenA: Set<object>, seenB: Set<object>): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }

  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    if (!(a instanceof Uint8Array && b instanceof Uint8Array)) return false;
    if (a.byteLength !== b.byteLength) return false;
    for (let i = 0; i < a.byteLength; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  const aIsArray = Array.isArray(a);
  const bIsArray = Array.isArray(b);
  if (aIsArray !== bIsArray) return false;

  if (seenA.has(a) || seenB.has(b)) {
    return a === b;
  }
  seenA.add(a);
  seenB.add(b);

  try {
    if (aIsArray && bIsArray) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) {
        if (!sameInputInner(a[i], b[i], seenA, seenB)) return false;
      }
      return true;
    }

    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
    const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
      if (!sameInputInner(objA[key], objB[key], seenA, seenB)) return false;
    }
    return true;
  } finally {
    seenA.delete(a);
    seenB.delete(b);
  }
}

/**
 * Mint a deterministic SHA-256 hex recovery key identifying a single tool call
 * within a session epoch and turn. Uses JSON array framing so adjacent fields
 * can never suffer delimiter-boundary collisions.
 */
export function computeRecoveryKey(input: RecoveryKeyInput): string {
  const tuple =
    input.blockIndex !== undefined
      ? [input.sessionId, input.epoch, input.turnId, input.callId, input.blockIndex]
      : [input.sessionId, input.epoch, input.turnId, input.callId];
  return crypto.createHash('sha256').update(JSON.stringify(tuple), 'utf-8').digest('hex');
}

function freezeRecord<TAnswer extends HoldAnswer>(
  record: MutableHoldRecord<TAnswer>,
): HoldRecord<TAnswer> {
  return {
    id: record.id,
    key: record.key,
    chatId: record.chatId,
    epoch: record.epoch,
    effectClass: record.effectClass,
    input: cloneValue(record.input),
    status: record.status,
    createdAt: record.createdAt,
    ...(record.resolvedAt !== undefined ? { resolvedAt: record.resolvedAt } : {}),
    ...(record.claimedAt !== undefined ? { claimedAt: record.claimedAt } : {}),
    ...(record.cancelledAt !== undefined ? { cancelledAt: record.cancelledAt } : {}),
    ...(record.cancelReason !== undefined ? { cancelReason: record.cancelReason } : {}),
    ...(record.answer !== undefined ? { answer: cloneValue(record.answer) as TAnswer } : {}),
    ...(record.meta !== undefined
      ? { meta: cloneValue(record.meta) as Record<string, unknown> }
      : {}),
  };
}

const MAX_SETTLED_HOLDS = 256;

export class HoldLedger<TAnswer extends HoldAnswer = HoldAnswer> {
  private readonly now: () => number;
  private readonly holds = new Map<string, MutableHoldRecord<TAnswer>>();
  private readonly waiters = new Map<string, Set<(record: HoldRecord<TAnswer>) => void>>();
  private epoch: number;

  private pruneSettled(): void {
    if (this.holds.size <= MAX_SETTLED_HOLDS) return;
    let excess = this.holds.size - MAX_SETTLED_HOLDS;
    for (const [id, record] of this.holds) {
      if (excess <= 0) break;
      if (record.status === 'pending' && record.epoch === this.epoch) continue;
      if (this.waiters.has(id)) continue;
      this.holds.delete(id);
      excess -= 1;
    }
  }

  constructor(opts: HoldLedgerOptions = {}) {
    const initial = opts.initialEpoch ?? 1;
    if (!Number.isInteger(initial) || initial < 1) {
      throw new Error(`initialEpoch must be a positive integer, got ${initial}`);
    }
    this.epoch = initial;
    this.now = opts.now ?? Date.now;
  }

  getEpoch(): number {
    return this.epoch;
  }

  /**
   * Advance the ledger epoch (e.g. after host restart or reconnect).
   * Any holds opened in an earlier epoch can no longer be resolved or claimed.
   */
  bumpEpoch(): number {
    this.epoch += 1;
    // Wake any waiters attached to now-stale holds so they never hang.
    for (const [id, record] of this.holds) {
      if (record.status === 'pending' && record.epoch !== this.epoch) {
        this.notifyWaiters(id, record);
      }
    }
    return this.epoch;
  }

  /** Open a new hold stamped with the current epoch and an immutable snapshot of `input`. */
  openHold(input: OpenHoldInput): HoldRecord<TAnswer> {
    if (!input.id) {
      throw new Error('Hold id must be a non-empty string');
    }
    if (this.holds.has(input.id)) {
      throw new Error(`Hold already exists: ${input.id}`);
    }
    const record: MutableHoldRecord<TAnswer> = {
      id: input.id,
      key: input.key ?? input.id,
      chatId: input.chatId,
      epoch: this.epoch,
      effectClass: input.effectClass ?? 'external',
      input: cloneValue(input.input),
      status: 'pending',
      createdAt: this.now(),
      ...(input.meta !== undefined
        ? { meta: cloneValue(input.meta) as Record<string, unknown> }
        : {}),
    };
    this.holds.set(record.id, record);
    this.pruneSettled();
    return freezeRecord(record);
  }

  /**
   * Resolve a pending hold in the current epoch.
   * Strictly idempotent: a second resolution (or stale-epoch / unknown / cancelled hold)
   * returns `false` without mutating the winning answer.
   */
  resolveHold(id: string, answer: TAnswer): boolean {
    const record = this.holds.get(id);
    if (!record) return false;
    if (record.status !== 'pending') return false;
    if (record.epoch !== this.epoch) return false;

    record.status = 'resolved';
    record.answer = cloneValue(answer) as TAnswer;
    record.resolvedAt = this.now();
    this.notifyWaiters(id, record);
    return true;
  }

  /**
   * Atomically claim an approved hold for execution (at-most-once).
   * Verifies: existence, not already claimed/cancelled, epoch match, resolved state,
   * `answer.approved === true`, and canonical `sameInput(hold.input, expectedInput)`.
   */
  claim(id: string, expectedInput: unknown): HoldClaimResult<TAnswer> {
    const record = this.holds.get(id);
    if (!record) {
      return { ok: false, reason: 'not_found' };
    }
    if (record.status === 'claimed') {
      return { ok: false, reason: 'already_claimed', hold: freezeRecord(record) };
    }
    if (record.status === 'cancelled') {
      return { ok: false, reason: 'cancelled', hold: freezeRecord(record) };
    }
    if (record.epoch !== this.epoch) {
      return { ok: false, reason: 'epoch_mismatch', hold: freezeRecord(record) };
    }
    if (record.status !== 'resolved' || !record.answer) {
      return { ok: false, reason: 'not_resolved', hold: freezeRecord(record) };
    }
    if (record.answer.approved !== true) {
      return { ok: false, reason: 'not_approved', hold: freezeRecord(record) };
    }
    if (!sameInput(record.input, expectedInput)) {
      return { ok: false, reason: 'input_mismatch', hold: freezeRecord(record) };
    }

    record.status = 'claimed';
    record.claimedAt = this.now();
    const snapshot = freezeRecord(record);
    return {
      ok: true,
      hold: snapshot,
      answer: snapshot.answer as TAnswer,
    };
  }

  /**
   * Cancel all pending and unclaimed-resolved holds belonging to `chatId`.
   * Already-claimed holds remain untouched. Returns the IDs of cancelled holds.
   */
  cancelChat(chatId: string, reason = 'cancelled'): string[] {
    const cancelledIds: string[] = [];
    const ts = this.now();
    for (const record of this.holds.values()) {
      if (record.chatId !== chatId) continue;
      if (record.status !== 'pending' && record.status !== 'resolved') continue;
      record.status = 'cancelled';
      record.cancelledAt = ts;
      record.cancelReason = reason;
      cancelledIds.push(record.id);
      this.notifyWaiters(record.id, record);
    }
    return cancelledIds;
  }

  /** Return all currently pending holds in the active epoch (optionally scoped to `chatId`). */
  listPending(chatId?: string): HoldRecord<TAnswer>[] {
    const pending: HoldRecord<TAnswer>[] = [];
    for (const record of this.holds.values()) {
      if (record.status !== 'pending') continue;
      if (record.epoch !== this.epoch) continue;
      if (chatId !== undefined && record.chatId !== chatId) continue;
      pending.push(freezeRecord(record));
    }
    return pending;
  }

  /** Inspect any hold record by ID. */
  getHold(id: string): HoldRecord<TAnswer> | undefined {
    const record = this.holds.get(id);
    return record ? freezeRecord(record) : undefined;
  }

  /** Await resolution, cancellation, or epoch invalidation of a hold. */
  waitForHold(id: string, signal?: AbortSignal): Promise<HoldRecord<TAnswer> | undefined> {
    const existing = this.holds.get(id);
    if (!existing) return Promise.resolve(undefined);
    if (existing.status !== 'pending' || existing.epoch !== this.epoch) {
      return Promise.resolve(freezeRecord(existing));
    }
    if (signal?.aborted) {
      return Promise.resolve(freezeRecord(existing));
    }
    return new Promise((resolve) => {
      let bucket = this.waiters.get(id);
      if (!bucket) {
        bucket = new Set();
        this.waiters.set(id, bucket);
      }
      const onSettle = (record: HoldRecord<TAnswer>) => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(record);
      };
      const onAbort = () => {
        bucket?.delete(onSettle);
        if (bucket && bucket.size === 0) this.waiters.delete(id);
        const latest = this.holds.get(id);
        resolve(latest ? freezeRecord(latest) : undefined);
      };
      bucket.add(onSettle);
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  /** Export a serializable snapshot for restart persistence. */
  exportState(): HoldLedgerSnapshot<TAnswer> {
    return {
      epoch: this.epoch,
      holds: [...this.holds.values()].map((record) => freezeRecord(record)),
    };
  }

  /**
   * Rehydrate holds from a persisted snapshot and optionally bump the epoch
   * immediately (default `true`, matching restart fencing).
   */
  importState(snapshot: HoldLedgerSnapshot<TAnswer>, opts?: { bumpEpoch?: boolean }): number {
    this.holds.clear();
    this.waiters.clear();
    this.epoch = Math.max(1, Math.floor(snapshot.epoch));
    for (const hold of snapshot.holds) {
      this.holds.set(hold.id, {
        id: hold.id,
        key: hold.key,
        chatId: hold.chatId,
        epoch: hold.epoch,
        effectClass: hold.effectClass,
        input: cloneValue(hold.input),
        status: hold.status,
        createdAt: hold.createdAt,
        ...(hold.resolvedAt !== undefined ? { resolvedAt: hold.resolvedAt } : {}),
        ...(hold.claimedAt !== undefined ? { claimedAt: hold.claimedAt } : {}),
        ...(hold.cancelledAt !== undefined ? { cancelledAt: hold.cancelledAt } : {}),
        ...(hold.cancelReason !== undefined ? { cancelReason: hold.cancelReason } : {}),
        ...(hold.answer !== undefined ? { answer: cloneValue(hold.answer) as TAnswer } : {}),
        ...(hold.meta !== undefined
          ? { meta: cloneValue(hold.meta) as Record<string, unknown> }
          : {}),
      });
    }
    return opts?.bumpEpoch === false ? this.epoch : this.bumpEpoch();
  }

  private notifyWaiters(id: string, record: MutableHoldRecord<TAnswer>): void {
    const bucket = this.waiters.get(id);
    if (!bucket) return;
    this.waiters.delete(id);
    const snapshot = freezeRecord(record);
    for (const resolve of bucket) {
      resolve(snapshot);
    }
  }
}
