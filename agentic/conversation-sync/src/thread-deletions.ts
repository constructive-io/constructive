import {
  classifySyncError,
  describeSyncError,
  moreActionable,
  SYNC_IDLE,
  type SyncErrorClassifier,
  type SyncStatusEvent,
} from './sync-status';
import { SyncWork } from './sync-work';
import { threadMeta } from './thread-tags';
import {
  assertNever,
  type RemoteThread,
  type SyncClock,
  type SyncLogger,
  type SyncScope,
  systemClock,
  type ThreadSyncClient,
} from './types';

export interface ScheduleDeletion {
  databaseId: string;
  state: 'pending' | 'done';
  [key: string]: unknown;
}

export type DeletionTarget =
  | { kind: 'thread'; threadId: string }
  | {
      kind: 'project';
      projectId: string;
      schedules: ScheduleDeletion | null;
      /** Keep the project's threads: only its schedules are deleted on the backend. */
      keepChats?: boolean;
    };

export interface DeletionOwner {
  userId: string;
  backend?: string;
}

type RecordMeta = { owner?: DeletionOwner; requestedAt: number };

export type DeletionRecord = DeletionTarget & RecordMeta;

export type ProjectDeletionRecord = Extract<DeletionTarget, { kind: 'project' }> & RecordMeta;

export interface ThreadDeletionStore {
  all(): DeletionRecord[];
  isRetired(threadId: string): boolean;
  add(records: DeletionRecord[]): Promise<void> | void;
  settle(record: DeletionRecord, retiredThreadIds: string[]): Promise<void> | void;
  retire(threadIds: string[]): Promise<void> | void;
  markSchedulesDone(record: ProjectDeletionRecord): Promise<void> | void;
  /** Flushes any prior in-memory-only changes to durable storage. */
  saved?(): Promise<void> | void;
}

function targetId(target: DeletionTarget): string {
  return target.kind === 'thread' ? target.threadId : target.projectId;
}

function scheduleDatabase(target: DeletionTarget): string | null {
  return target.kind === 'project' ? (target.schedules?.databaseId ?? null) : null;
}

function keepsChats(target: DeletionTarget): boolean {
  return target.kind === 'project' && target.keepChats === true;
}

export function sameDeletionRecord(left: DeletionRecord, right: DeletionRecord): boolean {
  return (
    left.kind === right.kind &&
    targetId(left) === targetId(right) &&
    scheduleDatabase(left) === scheduleDatabase(right) &&
    keepsChats(left) === keepsChats(right) &&
    left.owner?.userId === right.owner?.userId &&
    left.owner?.backend === right.owner?.backend
  );
}

/** In-memory reference implementation of `ThreadDeletionStore`. */
export class MemoryThreadDeletionStore implements ThreadDeletionStore {
  private records: DeletionRecord[] = [];
  private retired = new Set<string>();

  all(): DeletionRecord[] {
    return [...this.records];
  }

  isRetired(threadId: string): boolean {
    return this.retired.has(threadId);
  }

  add(records: DeletionRecord[]): void {
    for (const record of records) {
      if (!this.records.some((existing) => sameDeletionRecord(existing, record))) {
        this.records.push(record);
      }
    }
  }

  settle(record: DeletionRecord, retiredThreadIds: string[]): void {
    this.records = this.records.filter((existing) => !sameDeletionRecord(existing, record));
    this.retire(retiredThreadIds);
  }

  retire(threadIds: string[]): void {
    for (const id of threadIds) this.retired.add(id);
  }

  markSchedulesDone(record: ProjectDeletionRecord): void {
    this.records = this.records.map((existing) =>
      sameDeletionRecord(existing, record) && existing.kind === 'project' && existing.schedules
        ? { ...existing, schedules: { ...existing.schedules, state: 'done' as const } }
        : existing
    );
  }

  saved(): void {}
}

/** What one drain runs with, read once when it starts, so no step sees a later sign-in or backend change. */
export interface DrainContext {
  scope: SyncScope;
  client: Pick<ThreadSyncClient, 'deleteThread' | 'listThreads'>;
}

export interface ThreadDeletionsDeps {
  store: ThreadDeletionStore;
  /**
   * Resolves the current drain context:
   * - `null` when signed out (nothing to drain)
   * - `{ kind: 'session-expired' }` when signed in without a usable credential
   * - `DrainContext` when ready to drain
   */
  getDrainContext(): DrainContext | { kind: 'session-expired' } | null;
  /** Asks the sync lane to drain soon. */
  requestDrain?: () => void;
  /** True while the project is still stored in that workspace on this client. */
  isProjectStored?: (scope: SyncScope, projectId: string) => boolean;
  /** Deletes the schedules of the claimed database that name the project. */
  removeSchedules?: (
    projectId: string,
    claim: ScheduleDeletion,
    drain: DrainContext
  ) => Promise<void>;
  classifyError?: SyncErrorClassifier;
  clock?: SyncClock;
  logger?: SyncLogger;
}

type StepResult = 'done' | 'retry' | 'stop';

const STEP_RANK: Record<StepResult, number> = { done: 0, retry: 1, stop: 2 };

function worse(left: StepResult, right: StepResult): StepResult {
  return STEP_RANK[left] >= STEP_RANK[right] ? left : right;
}

/** The same ownership rule the pull applies: a thread with no owner is ours. */
export function isOwnThread(thread: Pick<RemoteThread, 'ownerId'>, userId: string): boolean {
  return !thread.ownerId || thread.ownerId === userId;
}

function ownedBy(owner: DeletionOwner | undefined, scope: SyncScope): boolean {
  if (!owner) return true;
  if (owner.userId !== scope.userId) return false;
  return owner.backend === undefined || owner.backend === scope.network;
}

const DELETIONS_NOT_SAVED =
  'Pending deletions could not be persisted; they remain in memory and will be retried on the next sync.';

/**
 * Owner of every deletion this client owes the backend.
 *
 * Lifecycle of a record:
 * - pending --every step done-----------------> removed, its threads retired
 * - pending --a step retries (server error)---> pending, the drain continues
 * - pending --a step stops (offline | auth)---> pending, the drain stops
 * - pending, other workspace --drain----------> untouched
 */
export class ThreadDeletions {
  private readonly deps: ThreadDeletionsDeps;
  private readonly clock: SyncClock;

  constructor(deps: ThreadDeletionsDeps, private readonly work = new SyncWork()) {
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
  }

  record(targets: DeletionTarget[], scope: SyncScope): Promise<void> {
    return this.work.closed ? Promise.resolve() : this.work.run(() => this.recordTargets(targets, scope));
  }

  private async recordTargets(targets: DeletionTarget[], scope: SyncScope): Promise<void> {
    const owner: DeletionOwner = { userId: scope.userId, backend: scope.network };
    const requestedAt = this.clock.now();
    await this.deps.store.add(targets.map((target) => ({ ...target, owner, requestedAt })));
  }

  requestDrain(): void {
    if (this.work.closed) return;
    this.deps.requestDrain?.();
  }

  /** Retires threads this client replaced, so a pull never restores them. */
  retire(threadIds: string[]): Promise<void> {
    if (this.work.closed) return Promise.resolve();
    return this.work.run(async () => { await this.deps.store.retire(threadIds); });
  }

  /** True while a deletion in this workspace covers the thread or its project, or the thread is retired. */
  covers(scope: SyncScope, threadId: string, projectId?: string): boolean {
    if (this.deps.store.isRetired(threadId)) return true;
    return this.deps.store
      .all()
      .some(
        (record) =>
          ownedBy(record.owner, scope) &&
          (record.kind === 'thread'
            ? record.threadId === threadId
            : !record.keepChats && !!projectId && record.projectId === projectId)
      );
  }

  /** True while a deletion in this workspace still covers the project. */
  coversProject(scope: SyncScope, projectId: string): boolean {
    return this.deps.store
      .all()
      .some(
        (record) =>
          ownedBy(record.owner, scope) &&
          record.kind === 'project' &&
          record.projectId === projectId
      );
  }

  /**
   * Settles the records of the signed-in workspace. Returns the most actionable
   * failure, or `idle`, so the sync lane can surface it and schedule a retry.
   */
  drain(): Promise<SyncStatusEvent> {
    return this.work.closed ? Promise.resolve(SYNC_IDLE) : this.work.run(() => this.drainPending());
  }

  private async drainPending(): Promise<SyncStatusEvent> {
    const outcome = new WorstOutcome(this.deps.classifyError, this.deps.logger);
    if (this.deps.store.saved) {
      await outcome.saving(Promise.resolve(this.deps.store.saved()));
    }
    const ctx = this.deps.getDrainContext();
    if (!ctx) return outcome.status();
    if ('kind' in ctx) return ctx;

    const mine = this.deps.store.all().filter((record) => ownedBy(record.owner, ctx.scope));
    if (mine.length === 0) return outcome.status();

    for (const record of mine) {
      if (record.kind !== 'thread') continue;
      const { result, deleted } = await this.deleteThreads([record.threadId], ctx.client, outcome);
      if (!(await this.settle(record, deleted, result, outcome))) return outcome.status();
    }
    const sweeps = mine.filter(
      (record): record is ProjectDeletionRecord => record.kind === 'project'
    );
    if (sweeps.length) await this.sweep(sweeps, ctx, outcome);
    return outcome.status();
  }

  private async settle(
    record: DeletionRecord,
    deleted: string[],
    result: StepResult,
    outcome: WorstOutcome
  ): Promise<boolean> {
    switch (result) {
      case 'done':
        await outcome.saving(Promise.resolve(this.deps.store.settle(record, deleted)));
        return true;
      case 'retry':
        await outcome.saving(Promise.resolve(this.deps.store.retire(deleted)));
        return true;
      case 'stop':
        await outcome.saving(Promise.resolve(this.deps.store.retire(deleted)));
        return false;
      default:
        return assertNever(result);
    }
  }

  private async sweep(
    records: ProjectDeletionRecord[],
    drain: DrainContext,
    outcome: WorstOutcome
  ): Promise<void> {
    const steps: { record: ProjectDeletionRecord; schedules: StepResult }[] = [];
    for (const record of records) {
      const schedules = await this.removeSchedules(record, drain, outcome);
      if (schedules === 'stop') return;
      steps.push({ record, schedules });
    }
    const sweepsThreads = steps.some(({ record }) => !record.keepChats);
    let threads: RemoteThread[] = [];
    if (sweepsThreads) {
      try {
        threads = await drain.client.listThreads();
      } catch (err) {
        outcome.note(err, 'listing threads for a project deletion');
        return;
      }
    }
    for (const { record, schedules } of steps) {
      const swept = record.keepChats
        ? { result: 'done' as StepResult, deleted: [] as string[] }
        : await this.deleteThreads(
            threads
              .filter((thread) => isOwnThread(thread, drain.scope.userId))
              .filter((thread) => threadMeta(thread).projectId === record.projectId)
              .map((thread) => thread.id),
            drain.client,
            outcome
          );
      const local = this.deps.isProjectStored?.(drain.scope, record.projectId) ? 'retry' : 'done';
      const result = worse(worse(schedules, swept.result), local);
      if (!(await this.settle(record, swept.deleted, result, outcome))) return;
    }
  }

  private async removeSchedules(
    record: ProjectDeletionRecord,
    drain: DrainContext,
    outcome: WorstOutcome
  ): Promise<StepResult> {
    const { schedules } = record;
    if (!schedules) return 'done';
    switch (schedules.state) {
      case 'done':
        return 'done';
      case 'pending': {
        if (!this.deps.removeSchedules) return 'retry';
        const forgotten = !(this.deps.isProjectStored?.(drain.scope, record.projectId) ?? false);
        try {
          await this.deps.removeSchedules(record.projectId, schedules, drain);
        } catch (err) {
          return outcome.note(err, `deleting the schedules of database ${schedules.databaseId}`);
        }
        if (!forgotten) return 'retry';
        await outcome.saving(Promise.resolve(this.deps.store.markSchedulesDone(record)));
        return 'done';
      }
      default:
        return assertNever(schedules.state);
    }
  }

  private async deleteThreads(
    threadIds: string[],
    client: Pick<ThreadSyncClient, 'deleteThread'>,
    outcome: WorstOutcome
  ): Promise<{ result: StepResult; deleted: string[] }> {
    const deleted: string[] = [];
    for (const threadId of threadIds) {
      try {
        const result = await client.deleteThread(threadId);
        this.deps.logger?.info?.(`[conversation-sync] backend thread ${threadId}: ${String(result)}`);
        deleted.push(threadId);
      } catch (err) {
        return { result: outcome.note(err, `deleting thread ${threadId}`), deleted };
      }
    }
    return { result: 'done', deleted };
  }
}

class WorstOutcome {
  private worst: SyncStatusEvent = SYNC_IDLE;

  constructor(
    private readonly classifyError?: SyncErrorClassifier,
    private readonly logger?: SyncLogger
  ) {}

  async saving(write: Promise<void>): Promise<void> {
    try {
      await write;
    } catch (err) {
      this.logger?.warn?.(
        `[conversation-sync] persisting deletions failed: ${describeSyncError(err)}`
      );
      this.worst = moreActionable(this.worst, { kind: 'error', message: DELETIONS_NOT_SAVED });
    }
  }

  note(err: unknown, what: string): 'retry' | 'stop' {
    this.logger?.warn?.(`[conversation-sync] ${what} failed: ${describeSyncError(err)}`);
    const status = classifySyncError(err, this.classifyError);
    this.worst = moreActionable(this.worst, status);
    return status.kind === 'offline' || status.kind === 'session-expired' ? 'stop' : 'retry';
  }

  status(): SyncStatusEvent {
    return this.worst;
  }
}
