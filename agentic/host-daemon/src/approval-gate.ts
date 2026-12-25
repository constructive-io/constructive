// Instant, idempotent in-host ApprovalGate (<30ms resolution) hardened with
// `./drivers` HoldLedger.
//
// Guarantees:
//  - Epoch-fenced holds (`bumpEpoch()` / `reset()` invalidates prior-epoch holds)
//  - Immutable input snapshot + canonical `sameInput` verification
//  - Strictly idempotent multi-device resolution (first writer wins)
//  - Atomic at-most-once `claim(approvalId, expectedInput)` before side effects
//  - Desktop-only step-up cards (`plan_app`, `render_variants`) refused from
//    remote callers (`isRemote: true`) without consuming the pending hold.

import crypto from 'node:crypto';

import {
  type HoldAnswer,
  type HoldClaimResult,
  HoldLedger,
  type HoldLedgerOptions,
  type HoldLedgerSnapshot,
  type HoldRecord,
  sameInput,
  type ToolEffectClass,
} from './drivers/index.js';
import type { HostEventLog } from './event-log.js';
import type {
  ApprovalRefusalCode,
  HostApprovalDecideResult,
  HostApprovalDecision,
  HostApprovalRequest,
} from './types.js';

export type { ApprovalRefusalCode, HostApprovalDecideResult };

export interface GateHoldAnswer extends HoldAnswer {
  decision: HostApprovalDecision;
  resolvedBy?: string;
}

export interface HostApprovalGateOptions {
  initialEpoch?: number;
  now?: () => number;
}

export interface HostApprovalDecideOptions {
  resolvedBy?: string;
  isRemote?: boolean;
  /** Optional canonical input check verified via `sameInput` before resolving. */
  expectedInput?: unknown;
}

export interface HostApprovalRequestOptions {
  effectClass?: ToolEffectClass;
  key?: string;
}

interface PendingEntry {
  request: HostApprovalRequest;
  epoch: number;
  resolve: (decision: HostApprovalDecision) => void;
  cleanup?: () => void;
}

export class HostApprovalGate {
  private readonly pending = new Map<string, PendingEntry>();
  private readonly ledger: HoldLedger<GateHoldAnswer>;
  private readonly events: HostEventLog;
  private readonly now: () => number;

  constructor(events: HostEventLog, options: HostApprovalGateOptions = {}) {
    this.events = events;
    this.now = options.now ?? Date.now;
    const ledgerOpts: HoldLedgerOptions = {
      ...(options.initialEpoch !== undefined ? { initialEpoch: options.initialEpoch } : {}),
      now: this.now,
    };
    this.ledger = new HoldLedger<GateHoldAnswer>(ledgerOpts);
  }

  /** Current fencing epoch of the underlying HoldLedger. */
  getEpoch(): number {
    return this.ledger.getEpoch();
  }

  /**
   * Advance the ledger epoch (e.g. on reset or daemon shutdown).
   * Any holds opened in an earlier epoch can no longer be resolved or claimed,
   * and any in-flight `request()` waiters from prior epochs immediately settle as `'deny'`.
   */
  bumpEpoch(reason = 'epoch_bumped'): number {
    const nextEpoch = this.ledger.bumpEpoch();
    for (const [id, entry] of [...this.pending]) {
      if (entry.epoch !== nextEpoch) {
        this.settlePending(id, 'deny', reason);
      }
    }
    return nextEpoch;
  }

  /** Reset the approval gate by advancing the epoch and denying all stale pending holds. */
  reset(reason = 'reset'): number {
    return this.bumpEpoch(reason);
  }

  /** Ask attached viewers to approve or deny a tool action. */
  request(
    input: Omit<HostApprovalRequest, 'id' | 'createdAt'> & { id?: string },
    signal?: AbortSignal,
    opts?: HostApprovalRequestOptions,
  ): Promise<HostApprovalDecision> {
    if (signal?.aborted) {
      return Promise.resolve('deny');
    }
    const createdAt = this.now();
    const request: HostApprovalRequest = {
      ...input,
      id: input.id ?? `apr-${crypto.randomUUID()}`,
      createdAt,
    };

    const hold = this.ledger.openHold({
      id: request.id,
      key:
        opts?.key ??
        (request.toolCallId ? `${request.chatId}:${request.toolCallId}:${request.id}` : request.id),
      chatId: request.chatId,
      input: request.input,
      effectClass: opts?.effectClass ?? 'external',
      meta: {
        tool: request.tool,
        title: request.title,
        ...(request.toolCallId ? { toolCallId: request.toolCallId } : {}),
        ...(request.desktopOnly ? { desktopOnly: true } : {}),
      },
    });

    return new Promise<HostApprovalDecision>((resolve) => {
      const onAbort = () => {
        this.ledger.resolveHold(request.id, {
          approved: false,
          decision: 'deny',
          reason: 'aborted',
          resolvedBy: 'aborted',
        });
        this.settlePending(request.id, 'deny', 'aborted');
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      this.pending.set(request.id, {
        request,
        epoch: hold.epoch,
        resolve,
        cleanup: signal ? () => signal.removeEventListener('abort', onAbort) : undefined,
      });
      this.events.append({
        kind: 'approval_requested',
        chatId: request.chatId,
        approval: request,
      });
    });
  }

  /** Resolve a pending approval. Idempotent and safe under concurrent multi-device clicks. */
  decide(
    approvalId: string,
    decision: HostApprovalDecision,
    opts?: HostApprovalDecideOptions,
  ): HostApprovalDecideResult {
    const hold = this.ledger.getHold(approvalId);
    if (!hold) {
      return { resolved: false, code: 'not_found', reason: 'not_found' };
    }
    if (hold.status === 'resolved' || hold.status === 'claimed') {
      const prior = hold.answer?.decision ?? (hold.answer?.approved ? 'allow' : 'deny');
      return {
        resolved: false,
        code: 'already_resolved',
        priorDecision: prior,
        reason: `already_resolved:${prior}`,
      };
    }
    if (hold.status === 'cancelled') {
      return {
        resolved: false,
        code: 'cancelled',
        reason: `cancelled:${hold.cancelReason ?? 'cancelled'}`,
      };
    }
    if (hold.epoch !== this.ledger.getEpoch()) {
      return { resolved: false, code: 'epoch_mismatch', reason: 'epoch_mismatch' };
    }

    const entry = this.pending.get(approvalId);
    if (!entry) {
      return { resolved: false, code: 'not_found', reason: 'not_found' };
    }
    if (entry.request.desktopOnly && opts?.isRemote) {
      return {
        resolved: false,
        code: 'desktop_only',
        reason: 'desktop_only: this approval must be answered on the host desktop',
      };
    }
    if (
      opts &&
      Object.prototype.hasOwnProperty.call(opts, 'expectedInput') &&
      opts.expectedInput !== undefined &&
      !sameInput(hold.input, opts.expectedInput)
    ) {
      return { resolved: false, code: 'input_mismatch', reason: 'input_mismatch' };
    }

    const answer: GateHoldAnswer = {
      approved: decision === 'allow' || decision === 'allow_always',
      decision,
      ...(opts?.resolvedBy ? { resolvedBy: opts.resolvedBy, reason: opts.resolvedBy } : {}),
    };
    const resolvedInLedger = this.ledger.resolveHold(approvalId, answer);
    if (!resolvedInLedger) {
      const latest = this.ledger.getHold(approvalId);
      if (latest && latest.epoch !== this.ledger.getEpoch()) {
        return { resolved: false, code: 'epoch_mismatch', reason: 'epoch_mismatch' };
      }
      if (latest?.answer) {
        const prior = latest.answer.decision;
        return {
          resolved: false,
          code: 'already_resolved',
          priorDecision: prior,
          reason: `already_resolved:${prior}`,
        };
      }
      if (latest?.status === 'cancelled') {
        return {
          resolved: false,
          code: 'cancelled',
          reason: `cancelled:${latest.cancelReason ?? 'cancelled'}`,
        };
      }
      return { resolved: false, code: 'not_found', reason: 'not_found' };
    }

    this.settlePending(approvalId, decision, opts?.resolvedBy);
    return { resolved: true };
  }

  /**
   * Atomically claim an approved hold for execution (at-most-once).
   * Verifies epoch match, resolved+approved state, not already claimed/cancelled,
   * and canonical `sameInput(approvedInput, expectedInput)`.
   */
  claim(approvalId: string, expectedInput: unknown): HoldClaimResult<GateHoldAnswer> {
    return this.ledger.claim(approvalId, expectedInput);
  }

  /** Verify whether `expectedInput` canonically matches the snapshotted hold input. */
  verifyInput(approvalId: string, expectedInput: unknown): boolean {
    const hold = this.ledger.getHold(approvalId);
    if (!hold) return false;
    return sameInput(hold.input, expectedInput);
  }

  /** Inspect an underlying HoldLedger record by approval ID. */
  getHold(approvalId: string): HoldRecord<GateHoldAnswer> | undefined {
    return this.ledger.getHold(approvalId);
  }

  /** Export a serializable snapshot of the underlying HoldLedger state. */
  exportLedgerState(): HoldLedgerSnapshot<GateHoldAnswer> {
    return this.ledger.exportState();
  }

  /** Rehydrate HoldLedger state (bumping the epoch by default to fence stale holds). */
  importLedgerState(
    snapshot: HoldLedgerSnapshot<GateHoldAnswer>,
    opts?: { bumpEpoch?: boolean },
  ): number {
    for (const id of [...this.pending.keys()]) {
      this.settlePending(id, 'deny', 'rehydrated');
    }
    return this.ledger.importState(snapshot, opts);
  }

  /** Deny every open approval for a chat (called on cooperative interrupt / chat delete). */
  denyForChat(chatId: string, reason = 'interrupted'): void {
    const cancelledIds = this.ledger.cancelChat(chatId, reason);
    for (const id of cancelledIds) {
      this.settlePending(id, 'deny', reason);
    }
    for (const [id, entry] of [...this.pending]) {
      if (entry.request.chatId === chatId) {
        this.settlePending(id, 'deny', reason);
      }
    }
  }

  list(chatId?: string): HostApprovalRequest[] {
    const currentEpoch = this.ledger.getEpoch();
    const all: HostApprovalRequest[] = [];
    for (const entry of this.pending.values()) {
      if (entry.epoch !== currentEpoch) continue;
      if (chatId && entry.request.chatId !== chatId) continue;
      all.push(entry.request);
    }
    return all;
  }

  private settlePending(
    approvalId: string,
    decision: HostApprovalDecision,
    resolvedBy?: string,
  ): void {
    const entry = this.pending.get(approvalId);
    if (!entry) return;
    this.pending.delete(approvalId);
    entry.cleanup?.();
    this.events.append({
      kind: 'approval_resolved',
      chatId: entry.request.chatId,
      approvalId,
      toolCallId: entry.request.toolCallId,
      decision,
      resolvedBy,
    });
    entry.resolve(decision);
  }
}
