import {
  ConversationRestoreService,
  type LocalSessionStore,
  type RestoreConversationStorePort,
  type RestoreProjectStorePort,
} from './conversation-restore';
import {
  type ConversationStorePort,
  ConversationSyncService,
  type SyncAgainResult,
  type SyncAuthContext,
  type SyncAuthResult,
} from './conversation-sync';
import { isHeld, type SyncOrder } from './conversation-link';
import {
  type RunAuthResult,
  type RunLogConversationStorePort,
  RunLogWriter,
} from './run-log-writer';
import { SyncLane } from './sync-lane';
import { SyncPoll } from './sync-poll';
import { SyncRetry } from './sync-retry';
import { SyncWork } from './sync-work';
import {
  SYNC_IDLE,
  type SyncErrorClassifier,
  type SyncStatusEvent,
} from './sync-status';
import {
  MemoryThreadDeletionStore,
  type ScheduleDeletion,
  ThreadDeletions,
  type ThreadDeletionsDeps,
  type ThreadDeletionStore,
} from './thread-deletions';
import {
  type CheckpointStore,
  type ConversationRecord,
  MemoryCheckpointStore,
  type RunLogSyncClient,
  type SyncClock,
  type SyncLogger,
  type SyncScope,
  systemClock,
  type ThreadSyncClient,
} from './types';

export interface ActiveSyncTarget {
  scope: SyncScope;
  endpointKey: string;
  threads: ThreadSyncClient;
  runs: RunLogSyncClient;
}

export type ActiveSyncTargetResult =
  | ActiveSyncTarget
  | { kind: 'signed-out' }
  | { kind: 'session-expired' };

export type UnifiedConversationStore = ConversationStorePort &
  RestoreConversationStorePort &
  RunLogConversationStorePort;

export interface CreateConversationSyncOptions {
  /** Resolves the active authenticated scope + thread/run clients, or signed-out/session-expired. */
  getTarget(): ActiveSyncTargetResult;
  conversations: UnifiedConversationStore;
  projects: RestoreProjectStorePort;
  localSessions: LocalSessionStore;
  /** Optional durable deletion store; defaults to in-memory `MemoryThreadDeletionStore`. */
  deletionStore?: ThreadDeletionStore;
  /** Optional durable checkpoint store; defaults to in-memory `MemoryCheckpointStore`. */
  checkpoints?: CheckpointStore;
  /** Shared with the host store that records in-memory hold order. */
  order?: SyncOrder;
  /** True while a conversation has a live session that must not be overwritten. */
  isSessionLive?: (conversationId: string) => boolean;
  /** Optional host-level project visibility check for run-log authorization. */
  isProjectVisible?: (projectId: string) => boolean;
  /** Optional database resolver wrapper around `createThread`. */
  withSyncDatabase?: <T>(
    conversation: ConversationRecord,
    auth: SyncAuthContext,
    write: (databaseId?: string) => Promise<T>
  ) => Promise<T>;
  getHostMachineId?: () => string | null;
  hasMachines?: () => boolean | undefined;
  isProjectStored?: (scope: SyncScope, projectId: string) => boolean;
  removeSchedules?: (
    projectId: string,
    claim: ScheduleDeletion,
    drain: { scope: SyncScope; client: Pick<ThreadSyncClient, 'deleteThread' | 'listThreads'> }
  ) => Promise<void>;
  closeSession?: (conversationId: string) => void;
  cloudAgentsEnabled?: boolean;
  onRestored?: (conversationIds: string[]) => void;
  onStatus?: (event: SyncStatusEvent) => void;
  classifyError?: SyncErrorClassifier;
  pollIntervalMs?: number;
  pollMaxIntervalMs?: number;
  retryDelayMs?: number;
  clock?: SyncClock;
  logger?: SyncLogger;
}

export interface ConversationSyncHandle {
  readonly lane: SyncLane;
  readonly poll: SyncPoll;
  readonly retry: SyncRetry;
  readonly deletions: ThreadDeletions;
  readonly sync: ConversationSyncService;
  readonly restore: ConversationRestoreService;
  readonly runLogWriter: RunLogWriter;
  /** Returns the latest emitted `SyncStatusEvent`. */
  status(): SyncStatusEvent;
  /** Subscribes to status updates; returns an unsubscribe callback. */
  onStatus(listener: (event: SyncStatusEvent) => void): () => void;
  /** Pushes a single conversation (or reconciles all pending when omitted). */
  push(conversationId?: string): Promise<void>;
  /** Full sync through the lane: drain deletions -> push pending -> flush run log -> full pull. */
  syncAll(): Promise<void>;
  /** Full pull through the lane: drain deletions -> full pull. */
  pull(): Promise<void>;
  /** Incremental pull through the lane: drain deletions -> pullChanged. */
  pullChanged(): Promise<void>;
  /** Keep or revive a held conversation. */
  syncAgain(conversationId: string, threadId: string | undefined): Promise<SyncAgainResult>;
  /** Stops background poll and retry timers and parks any open run-log sessions. */
  cancel(): Promise<void>;
  /** Permanently stops this handle and waits for active work and parked runs. */
  close(): Promise<void>;
}

/**
 * Composes `ThreadDeletions`, `ConversationSyncService`, `ConversationRestoreService`,
 * `RunLogWriter`, `SyncLane`, `SyncPoll`, and `SyncRetry` behind one portable handle.
 */
export function createConversationSync(
  options: CreateConversationSyncOptions
): ConversationSyncHandle {
  const clock = options.clock ?? systemClock;
  const work = new SyncWork();
  const listeners = new Set<(event: SyncStatusEvent) => void>();
  let currentStatus: SyncStatusEvent = SYNC_IDLE;
  let closeTask: Promise<void> | undefined;

  const emitStatus = (event: SyncStatusEvent): void => {
    if (work.closed) return;
    currentStatus = event;
    options.onStatus?.(event);
    for (const listener of listeners) listener(event);
  };

  const onStatus = (listener: (event: SyncStatusEvent) => void): (() => void) => {
    if (work.closed) return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const getAuth = (): SyncAuthResult => {
    const target = options.getTarget();
    if ('kind' in target) {
      return target.kind === 'signed-out'
        ? { fail: { kind: 'session-expired' }, emit: false }
        : { fail: { kind: 'session-expired' }, emit: true };
    }
    return {
      client: target.threads,
      scope: target.scope,
      endpointKey: target.endpointKey,
    };
  };

  let laneRef: SyncLane | null = null;

  const deletionDeps: ThreadDeletionsDeps = {
    store: options.deletionStore ?? new MemoryThreadDeletionStore(),
    getDrainContext: () => {
      const target = options.getTarget();
      if ('kind' in target) {
        return target.kind === 'signed-out' ? null : { kind: 'session-expired' };
      }
      return { scope: target.scope, client: target.threads };
    },
    requestDrain: () => {
      void laneRef?.deletions();
    },
    isProjectStored: options.isProjectStored,
    removeSchedules: options.removeSchedules,
    classifyError: options.classifyError,
    clock,
    logger: options.logger,
  };
  const deletions = new ThreadDeletions(deletionDeps, work);

  const sync = new ConversationSyncService({
    order: options.order,
    conversations: options.conversations,
    projects: options.projects,
    // A push already in flight must still record an abandoned thread before settling.
    deletions: new ThreadDeletions(deletionDeps),
    getAuth,
    withSyncDatabase: options.withSyncDatabase,
    getHostMachineId: options.getHostMachineId,
    onStatus: emitStatus,
    classifyError: options.classifyError,
    clock,
    logger: options.logger,
  }, work);

  const restore = new ConversationRestoreService({
    order: options.order,
    conversations: options.conversations,
    projects: options.projects,
    deletions,
    localSessions: options.localSessions,
    checkpoints: options.checkpoints ?? new MemoryCheckpointStore(),
    getClients: () => {
      const target = options.getTarget();
      if ('kind' in target) return null;
      return {
        threads: target.threads,
        runLog: target.runs,
        scope: target.scope,
        scopeKey: `${target.scope.userId}::${target.scope.network}::${target.endpointKey}`,
      };
    },
    isSessionLive: options.isSessionLive ?? (() => false),
    cloudAgentsEnabled: options.cloudAgentsEnabled,
    onRestored: options.onRestored,
    onStatus: emitStatus,
    classifyError: options.classifyError,
    clock,
    logger: options.logger,
  }, work);

  const authorizeRun = (conversationId: string): RunAuthResult => {
    const chat = options.conversations.get(conversationId);
    if (!chat) return { fail: null };
    if (chat.projectId && options.isProjectVisible && !options.isProjectVisible(chat.projectId)) {
      return { fail: null };
    }
    if (isHeld(chat)) return { fail: null };
    const target = options.getTarget();
    if ('kind' in target) {
      return target.kind === 'signed-out' ? { fail: null } : { fail: { kind: 'session-expired' } };
    }
    if (chat.ownerId && chat.ownerId !== target.scope.userId) return { fail: null };
    return { client: target.runs, userId: target.scope.userId };
  };

  const runLogWriter = new RunLogWriter({
    conversations: options.conversations,
    chatSync: sync,
    authorizeRun,
    onStatus: emitStatus,
    closeSession: options.closeSession,
    classifyError: options.classifyError,
    clock,
    logger: options.logger,
  }, work);

  const lane = new SyncLane({
    drainDeletions: () => deletions.drain(),
    pushPending: (prior) => sync.reconcile(prior),
    flushRunLog: () => runLogWriter.flush(),
    pullThreads: () => restore.pull(),
    pullChanged: () => restore.pullChanged(),
    onStatus: emitStatus,
  }, work);
  laneRef = lane;

  const retry = new SyncRetry(
    () => lane.full(),
    options.retryDelayMs,
    options.logger
  );
  let cancellations = 0;
  const unsubscribeRetry = onStatus((event) => {
    if (cancellations === 0) retry.note(event);
  });

  const poll = new SyncPoll({
    pull: () => lane.poll(),
    isSignedIn: () => !('kind' in options.getTarget()),
    hasMachines: options.hasMachines,
    onStatus,
    baseIntervalMs: options.pollIntervalMs,
    maxIntervalMs: options.pollMaxIntervalMs,
  });

  return {
    lane,
    poll,
    retry,
    deletions,
    sync,
    restore,
    runLogWriter,
    status: () => currentStatus,
    onStatus,
    push: async (conversationId?: string) => {
      if (conversationId) {
        await sync.syncConversation(conversationId);
      } else {
        await lane.full();
      }
    },
    syncAll: () => lane.full(),
    pull: () => lane.pull(),
    pullChanged: () => lane.poll(),
    syncAgain: (conversationId, threadId) => sync.syncAgain(conversationId, threadId),
    cancel: async () => {
      if (closeTask) return closeTask;
      cancellations += 1;
      poll.dispose();
      retry.cancel();
      const parking = runLogWriter.parkAll();
      work.afterActive(() => { cancellations -= 1; });
      await parking;
    },
    close: () => {
      if (closeTask) return closeTask;
      work.closed = true;
      closeTask = Promise.resolve().then(() => runLogWriter.close());
      poll.close();
      unsubscribeRetry();
      retry.close();
      listeners.clear();
      return closeTask;
    },
  };
}
