import { isTerminalStatus } from '@agentic-kit/run-log-client';

import { isHeld, nextSyncStep, type SyncOrder } from './conversation-link';
import {
  projectRestoredSession,
  readRestoreLogs,
  shouldKeepLocalSession,
} from './restore-session';
import {
  type ProjectLookup,
  readThreadIdentity,
  restoreTarget,
  type ThreadIdentity,
} from './restore-target';
import {
  classifySyncError,
  describeSyncError,
  type SyncErrorClassifier,
  type SyncStatusEvent,
} from './sync-status';
import { SyncWork } from './sync-work';
import { isOwnThread, type ThreadDeletions } from './thread-deletions';
import {
  type CheckpointStore,
  type ConversationPlacement,
  type ConversationRecord,
  MemoryCheckpointStore,
  PLACEMENT_CLOUD,
  type ProjectRecord,
  type RemoteRun,
  type RemoteThread,
  type RunLogSyncClient,
  sameSyncScope,
  type SyncClock,
  type SyncLogger,
  type SyncScope,
  systemClock,
  type ThreadSyncClient,
} from './types';

/**
 * How far the poll's cursor is pulled back before it lists. A row written while
 * a pull runs, or a backend clock slightly ahead of this client's, is still
 * listed by the next poll.
 */
export const CHANGE_OVERLAP_MS = 60_000;

/** A thread whose restore failed this many times waits for a full pull. */
export const MAX_RESTORE_ATTEMPTS = 5;

export interface RestoreClients {
  threads: Pick<ThreadSyncClient, 'listThreads'>;
  runLog: Pick<RunLogSyncClient, 'listRuns' | 'listChangedRuns' | 'read'>;
  scope: SyncScope;
  scopeKey: string;
}

export interface UpsertRestoredInput {
  id: string;
  projectId?: string;
  scope: SyncScope;
  title: string;
  createdAt: number;
  updatedAt: number;
  remoteId: string;
  ownerId: string;
  syncedAt: number;
  placement?: ConversationPlacement;
  sessionKey?: string;
  runId?: string;
}

export interface RestoreConversationStorePort {
  get(id: string): ConversationRecord | undefined;
  all(): ConversationRecord[];
  clearSyncHold(id: string, threadId: string, listedAt: number): Promise<boolean> | boolean;
  adoptRemoteTitle(id: string, threadId: string, title: string): Promise<boolean> | boolean;
  upsertRestored(input: UpsertRestoredInput): Promise<void> | void;
}

export interface RestoreProjectStorePort extends ProjectLookup {
  currentScope(): SyncScope | null;
  createRestoredProject(input: {
    projectId?: string;
    name: string;
    dirName: string;
    databaseId?: string;
    scope: SyncScope;
  }): Promise<ProjectRecord>;
}

/** Portable storage port for local JSONL session transcripts (no Node fs/path). */
export interface LocalSessionStore {
  /** Reads the existing JSONL transcript for a session key, or `''` when absent. */
  read(sessionKey: string): Promise<string> | string;
  /** Writes a projected JSONL transcript and returns the stored session key. */
  write(input: {
    conversationId: string;
    projectId?: string;
    jsonl: string;
  }): Promise<string> | string;
}

export interface ConversationRestoreDeps {
  order?: SyncOrder;
  conversations: RestoreConversationStorePort;
  projects: RestoreProjectStorePort;
  deletions: Pick<ThreadDeletions, 'covers'>;
  localSessions: LocalSessionStore;
  /** Resolves active remote clients and scope key, or `null` while signed out / unready. */
  getClients(): RestoreClients | null;
  /** True while a conversation has a live session — never rewrite its transcript under it. */
  isSessionLive: (conversationId: string) => boolean;
  /** Optional durable checkpoint store; defaults to in-memory `MemoryCheckpointStore`. */
  checkpoints?: CheckpointStore;
  /** Whether cloud-placed threads restore as cloud conversations without a local transcript. Defaults to true. */
  cloudAgentsEnabled?: boolean;
  /** Fired once per pull that changed something. */
  onRestored?: (conversationIds: string[]) => void;
  /** Fired only when a whole pull fails to list threads. */
  onStatus?: (event: SyncStatusEvent) => void;
  classifyError?: SyncErrorClassifier;
  clock?: SyncClock;
  logger?: SyncLogger;
}

export type RestoreSkipReason =
  | 'invalid-identity'
  | 'deletion-pending'
  | 'already-local'
  | 'held-after-listing'
  | 'no-runs'
  | 'live-session'
  | 'up-to-date'
  | 'no-history'
  | 'hidden-project';

export type RestoreOutcome =
  | { kind: 'restored'; conversationId: string }
  | { kind: 'updated'; conversationId: string; deferredLive?: boolean }
  | { kind: 'skipped'; reason: RestoreSkipReason };

/**
 * Best-effort, signed-in-gated restore of resumable sessions from the run log.
 * Complete local sessions and live sessions stay untouched. Scope and pending
 * deletions are rechecked before writes so a concurrent delete always wins.
 */
export class ConversationRestoreService {
  private readonly deps: ConversationRestoreDeps;
  private readonly checkpoints: CheckpointStore;
  private readonly clock: SyncClock;
  private readonly cloudAgentsEnabled: boolean;
  private activeScopeKey: string | null = null;
  private listingCursor: number | null = null;
  private readonly failedRestores = new Map<string, number>();
  private readonly liveDeferred = new Set<string>();

  constructor(deps: ConversationRestoreDeps, private readonly work = new SyncWork()) {
    this.deps = deps;
    this.checkpoints = deps.checkpoints ?? new MemoryCheckpointStore();
    this.clock = deps.clock ?? systemClock;
    this.cloudAgentsEnabled = deps.cloudAgentsEnabled ?? true;
  }

  /** Restores every thread the account owns that this client is behind on. */
  pull(): Promise<string[]> {
    return this.work.closed ? Promise.resolve([]) : this.work.run(() => this.restore('full'));
  }

  /**
   * Incremental pull: lists only threads and runs that changed since the last
   * settled listing cursor, plus threads whose last restore failed (up to `MAX_RESTORE_ATTEMPTS`).
   */
  pullChanged(): Promise<string[]> {
    return this.work.closed ? Promise.resolve([]) : this.work.run(() => this.restore('incremental'));
  }

  private async restore(mode: 'full' | 'incremental'): Promise<string[]> {
    const clients = this.deps.getClients();
    if (!clients) {
      if (this.activeScopeKey) await this.checkpoints.clear(this.activeScopeKey);
      this.activeScopeKey = null;
      this.listingCursor = null;
      this.failedRestores.clear();
      this.liveDeferred.clear();
      return [];
    }

    const currentScope = this.deps.projects.currentScope();
    if (!currentScope || !sameSyncScope(currentScope, clients.scope)) return [];

    if (this.activeScopeKey !== clients.scopeKey) {
      if (this.activeScopeKey !== null) {
        await this.checkpoints.clear(this.activeScopeKey);
        this.listingCursor = null;
      } else if (mode === 'incremental') {
        this.listingCursor = await this.checkpoints.get(clients.scopeKey);
      }
      if (this.work.closed) return [];
      this.activeScopeKey = clients.scopeKey;
      this.failedRestores.clear();
      this.liveDeferred.clear();
    }

    const since = mode === 'incremental' ? this.listingCursor : null;
    const listedAt = this.deps.order?.next() ?? nextSyncStep();
    const listingStartedAt = this.clock.now();

    let threads: RemoteThread[];
    try {
      threads =
        since === null
          ? await clients.threads.listThreads()
          : await this.changedThreads(clients, since);
    } catch (err) {
      this.deps.logger?.warn?.(
        `[conversation-sync] pull failed to list threads: ${describeSyncError(err)}`
      );
      this.deps.onStatus?.(classifySyncError(err, this.deps.classifyError));
      return [];
    }

    if (this.work.closed || this.activeScopeKey !== clients.scopeKey) return [];
    if (since === null) {
      // A full listing can uncover unfinished work older than the stored cursor.
      await this.checkpoints.clear(clients.scopeKey);
      if (this.work.closed || this.activeScopeKey !== clients.scopeKey) return [];
      this.listingCursor = null;
      this.failedRestores.clear();
      this.liveDeferred.clear();
    }

    const restored: string[] = [];
    let complete = true;
    for (const thread of threads) {
      if (!this.scopeStillActive(clients.scope)) {
        complete = false;
        break;
      }
      if (!isOwnThread(thread, clients.scope.userId)) continue;
      try {
        const outcome = await this.restoreThread(clients.runLog, thread, clients.scope, listedAt);
        if (outcome.kind !== 'skipped') restored.push(outcome.conversationId);
        if (this.activeScopeKey === clients.scopeKey) {
          this.failedRestores.delete(thread.id);
          const deferredLive =
            (outcome.kind === 'skipped' && outcome.reason === 'live-session') ||
            (outcome.kind === 'updated' && outcome.deferredLive === true);
          if (deferredLive) this.liveDeferred.add(thread.id);
          else this.liveDeferred.delete(thread.id);
        }
      } catch (err) {
        this.deps.logger?.warn?.(
          `[conversation-sync] pull failed for thread ${thread.id}: ${describeSyncError(err)}`
        );
        if (this.activeScopeKey === clients.scopeKey) this.noteFailedRestore(thread.id);
      }
    }

    if (
      complete &&
      this.activeScopeKey === clients.scopeKey &&
      this.scopeStillActive(clients.scope)
    ) {
      this.listingCursor = listingStartedAt;
      if (this.failedRestores.size === 0 && this.liveDeferred.size === 0) {
        await this.checkpoints.set(clients.scopeKey, listingStartedAt);
      }
    }
    if (restored.length && !this.work.closed) {
      this.deps.logger?.info?.(
        `[conversation-sync] restored ${restored.length} conversation(s) from backend`
      );
      this.deps.onRestored?.(restored);
    }
    return restored;
  }

  private async changedThreads(
    clients: RestoreClients,
    since: number
  ): Promise<RemoteThread[]> {
    const changedSince = new Date(since - CHANGE_OVERLAP_MS).toISOString();
    const [threads, runs] = await Promise.all([
      clients.threads.listThreads({ changedSince }),
      clients.runLog.listChangedRuns(changedSince),
    ]);
    const listed = new Map(threads.map((thread) => [thread.id, thread]));
    const missing = [
      ...new Set([...runs.map((run) => run.threadId), ...this.retryIds(), ...this.liveDeferred]),
    ].filter((id) => !listed.has(id));
    if (missing.length) {
      for (const thread of await clients.threads.listThreads({ ids: missing })) {
        listed.set(thread.id, thread);
      }
      for (const threadId of this.retryIds()) {
        if (!listed.has(threadId)) this.failedRestores.delete(threadId);
      }
      for (const threadId of [...this.liveDeferred]) {
        if (!listed.has(threadId)) this.liveDeferred.delete(threadId);
      }
    }
    return [...listed.values()];
  }

  private retryIds(): string[] {
    return [...this.failedRestores]
      .filter(([, attempts]) => attempts < MAX_RESTORE_ATTEMPTS)
      .map(([threadId]) => threadId);
  }

  private noteFailedRestore(threadId: string): void {
    const attempts = (this.failedRestores.get(threadId) ?? 0) + 1;
    this.failedRestores.set(threadId, attempts);
    if (attempts === MAX_RESTORE_ATTEMPTS) {
      this.deps.logger?.warn?.(
        `[conversation-sync] thread ${threadId} failed to restore ${attempts} times; waiting for a full pull`
      );
    }
  }

  private scopeStillActive(scope: SyncScope): boolean {
    return !this.work.closed && sameSyncScope(scope, this.deps.projects.currentScope());
  }

  private stillWanted(scope: SyncScope, identity: ThreadIdentity): boolean {
    return (
      this.scopeStillActive(scope) &&
      !this.deps.deletions.covers(scope, identity.threadId, identity.projectId)
    );
  }

  private async restoreThread(
    runLog: Pick<RunLogSyncClient, 'listRuns' | 'read'>,
    thread: RemoteThread,
    scope: SyncScope,
    listedAt: number
  ): Promise<RestoreOutcome> {
    const { conversations, projects } = this.deps;
    const check = readThreadIdentity(thread, (id) => projects.hasStoredProject(id));
    if (check.ok === false) {
      this.deps.logger?.warn?.(
        `[conversation-sync] skipped a backend thread with an invalid ${check.reason}`
      );
      return { kind: 'skipped', reason: 'invalid-identity' };
    }
    const identity = check.identity;
    if (!this.stillWanted(scope, identity)) {
      this.deps.logger?.info?.(
        `[conversation-sync] skipped thread ${thread.id}: its deletion is pending`
      );
      return { kind: 'skipped', reason: 'deletion-pending' };
    }

    const local = conversations
      .all()
      .find(
        (chat) =>
          chat.remoteId === thread.id &&
          (!chat.ownerId || chat.ownerId === scope.userId) &&
          (!chat.projectId ||
            !projects.hasStoredProject(chat.projectId) ||
            !!projects.get(chat.projectId))
      );
    if (!local && conversations.get(thread.id)) {
      return { kind: 'skipped', reason: 'already-local' };
    }

    const unheld =
      local && isHeld(local)
        ? await conversations.clearSyncHold(local.id, thread.id, listedAt)
        : undefined;
    if (local && isHeld(local) && !unheld) {
      return { kind: 'skipped', reason: 'held-after-listing' };
    }
    if (!this.scopeStillActive(scope)) return { kind: 'skipped', reason: 'deletion-pending' };
    if (local) await this.adoptRemoteTitle(local, thread);
    const skip = (reason: RestoreSkipReason): RestoreOutcome =>
      unheld && local
        ? {
            kind: 'updated',
            conversationId: local.id,
            ...(reason === 'live-session' ? { deferredLive: true } : {}),
          }
        : { kind: 'skipped', reason };

    if (!this.scopeStillActive(scope)) return skip('deletion-pending');
    const rawRuns = await runLog.listRuns(thread.id);
    if (rawRuns.length === 0) return skip('no-runs');
    const runs = sortRunsChronologically(rawRuns);
    if (!this.stillWanted(scope, identity)) return skip('deletion-pending');

    const remoteLatestAt = Math.max(...runs.map((run) => Date.parse(run.updatedAt)));
    if (local && this.deps.isSessionLive(local.id)) return skip('live-session');

    if (this.cloudAgentsEnabled && runs.at(-1)?.placement === PLACEMENT_CLOUD) {
      if (local?.placement === PLACEMENT_CLOUD) return skip('up-to-date');
      if (local?.sessionKey) {
        const localText = await this.deps.localSessions.read(local.sessionKey);
        if (localText.trim()) {
          const remoteLogs = await readRestoreLogs(runLog, runs);
          if (this.deps.isSessionLive(local.id)) return skip('live-session');
          if (shouldKeepLocalSession(localText, remoteLogs)) return skip('up-to-date');
        }
      }
      const restored = await this.restoreCloudThread(thread, identity, runs, local, scope);
      return restored ?? skip('up-to-date');
    }

    const logs = await readRestoreLogs(runLog, runs);
    if (logs.length === 0) return skip('no-history');
    if (local && this.deps.isSessionLive(local.id)) return skip('live-session');

    if (
      local?.sessionKey &&
      shouldKeepLocalSession(await this.deps.localSessions.read(local.sessionKey), logs)
    ) {
      return skip('up-to-date');
    }

    const placement = await this.ensureProject(identity, scope);
    if (!placement) return skip('hidden-project');
    const projectId = placement.kind === 'project' ? placement.projectId : undefined;
    const conversationId = local?.id ?? thread.id;

    if (!this.stillWanted(scope, identity)) return skip('deletion-pending');
    if (this.deps.isSessionLive(conversationId)) return skip('live-session');
    const jsonl = projectRestoredSession(logs, {
      sessionId: conversationId,
      cwd: projectId ? projects.get(projectId)?.cwd : undefined,
      timestamp: thread.createdAt,
    });
    const sessionKey = await this.deps.localSessions.write({
      conversationId,
      projectId,
      jsonl,
    });

    if (!this.stillWanted(scope, identity)) return skip('deletion-pending');
    if (this.deps.isSessionLive(conversationId)) return skip('live-session');
    const open = findLastRun(runs, (run) => !isTerminalStatus(run.status));
    await conversations.upsertRestored({
      id: conversationId,
      ...(projectId ? { projectId } : {}),
      scope,
      title: thread.title ?? local?.title ?? 'Restored chat',
      createdAt: Date.parse(thread.createdAt),
      updatedAt: remoteLatestAt,
      remoteId: thread.id,
      ownerId: thread.ownerId ?? scope.userId,
      syncedAt: this.clock.now(),
      sessionKey,
      runId: open?.id,
    });
    return { kind: 'restored', conversationId };
  }

  private async restoreCloudThread(
    thread: RemoteThread,
    identity: ThreadIdentity,
    runs: RemoteRun[],
    local: ConversationRecord | undefined,
    scope: SyncScope
  ): Promise<RestoreOutcome | null> {
    if (local?.placement === PLACEMENT_CLOUD) return null;
    const placement = await this.ensureProject(identity, scope);
    if (!placement || !this.stillWanted(scope, identity)) return null;
    const projectId = placement.kind === 'project' ? placement.projectId : undefined;
    const conversationId = local?.id ?? thread.id;
    const open = findLastRun(runs, (run) => !isTerminalStatus(run.status));
    await this.deps.conversations.upsertRestored({
      id: conversationId,
      ...(projectId ? { projectId } : {}),
      scope,
      title: thread.title ?? local?.title ?? 'Restored chat',
      createdAt: Date.parse(thread.createdAt),
      updatedAt: Math.max(...runs.map((run) => Date.parse(run.updatedAt))),
      remoteId: thread.id,
      ownerId: thread.ownerId ?? scope.userId,
      syncedAt: this.clock.now(),
      placement: PLACEMENT_CLOUD,
      runId: open?.id,
    });
    return { kind: 'restored', conversationId };
  }

  private async adoptRemoteTitle(local: ConversationRecord, thread: RemoteThread): Promise<void> {
    const title = thread.title?.trim();
    if (!title) return;
    if (!(await this.deps.conversations.adoptRemoteTitle(local.id, thread.id, title))) return;
    this.deps.logger?.info?.(
      `[conversation-sync] adopted remote title for conversation ${local.id}`
    );
  }

  private async ensureProject(
    identity: ThreadIdentity,
    scope: SyncScope
  ): Promise<{ kind: 'project'; projectId: string } | { kind: 'projectless' } | null> {
    const target = restoreTarget(identity, this.deps.projects);
    if (target.kind === 'projectless') return { kind: 'projectless' };
    if (target.kind === 'attach') return { kind: 'project', projectId: target.projectId };
    if (target.kind === 'skip' || !this.stillWanted(scope, identity)) return null;
    const created = await this.deps.projects.createRestoredProject({
      projectId: target.projectId,
      name: target.name,
      dirName: target.dirName,
      databaseId: target.databaseId,
      scope,
    });
    if (!this.stillWanted(scope, identity)) return null;
    this.deps.logger?.info?.(
      `[conversation-sync] restored project ${created.id} (${target.name})`
    );
    return { kind: 'project', projectId: created.id };
  }
}

function sortRunsChronologically(runs: readonly RemoteRun[]): RemoteRun[] {
  return [...runs].sort((a, b) => {
    const aTime = Date.parse(a.createdAt ?? a.updatedAt);
    const bTime = Date.parse(b.createdAt ?? b.updatedAt);
    return aTime - bTime;
  });
}

function findLastRun<T>(items: readonly T[], predicate: (item: T) => boolean): T | undefined {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (predicate(items[i])) return items[i];
  }
  return undefined;
}
