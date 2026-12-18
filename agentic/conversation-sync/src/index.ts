/**
 * `@agentic-kit/conversation-sync` — portable conversation sync and restore:
 * push, incremental pull, reconciliation, tombstones, cursors, sync lane/poll/retry,
 * and local run-log writer lifecycle.
 *
 * Browser-safe: zero Node builtins, zero Electron, zero filesystem assumptions.
 */

export { coalesceRuns } from './coalesce-runs';
export {
  afterHold,
  afterHoldCleared,
  afterKeep,
  afterMove,
  afterRename,
  afterRestore,
  afterSync,
  afterUnlink,
  canKeepHeld,
  type ConversationLink,
  conversationLink,
  createSyncOrder,
  type GoneThreadOutcome,
  heldOn,
  isHeld,
  isThreadGone,
  type LinkFields,
  type LinkFlags,
  nextSyncStep,
  pushLands,
  type PushStart,
  sameLinkFields,
  type SyncOrder,
  takesListedTitle,
  withLink,
  withRun,
} from './conversation-link';
export {
  CHANGE_OVERLAP_MS,
  type ConversationRestoreDeps,
  ConversationRestoreService,
  type LocalSessionStore,
  MAX_RESTORE_ATTEMPTS,
  type RestoreClients,
  type RestoreConversationStorePort,
  type RestoreOutcome,
  type RestoreProjectStorePort,
  type RestoreSkipReason,
  type UpsertRestoredInput,
} from './conversation-restore';
export {
  type ApplySyncStateInput,
  type ConversationStorePort,
  type ConversationSyncDeps,
  ConversationSyncService,
  type PushProjectStorePort,
  type SyncAgainResult,
  type SyncAuthContext,
  type SyncAuthResult,
  type SyncConversationOptions,
} from './conversation-sync';
export {
  type ActiveSyncTarget,
  type ActiveSyncTargetResult,
  type ConversationSyncHandle,
  createConversationSync,
  type CreateConversationSyncOptions,
  type UnifiedConversationStore,
} from './facade';
export { KeyedQueue } from './keyed-queue';
export {
  projectRestoredSession,
  readRestoreLogs,
  shouldKeepLocalSession,
} from './restore-session';
export {
  type IdentityCheck,
  type ProjectLookup,
  readThreadIdentity,
  type RestoreTarget,
  restoreTarget,
  safeDirName,
  type ThreadIdentity,
} from './restore-target';
export {
  afterLinkChange,
  afterTurn,
  BARE_SESSION,
  ChatSlots,
  laneOf,
  type OpenedRunLog,
  type OpenRun,
  openRun,
  openSession,
  type RunLogLane,
  type Slot,
  type SlotMove,
  type SlotState,
} from './run-log-slots';
export {
  RunLogEventStore,
  type RunLogEventStoreOptions,
  RunLogPaused,
  type RunLogSeed,
  type RunLogStoreClient,
  seedRunLogStore,
} from './run-log-store';
export {
  isHandedOff,
  recoverStaleRuns,
  type RunAuthResult,
  type RunLifecycleEvent,
  type RunLogConversationStorePort,
  RunLogWriter,
  type RunLogWriterDeps,
  type RunThreadSource,
} from './run-log-writer';
export { SyncLane, type SyncLaneDeps } from './sync-lane';
export {
  appWindowEvents,
  type PollVisibility,
  type PollWindow,
  type PollWindowEmitter,
  type PollWindowEvents,
  SYNC_POLL_INTERVAL_MS,
  SYNC_POLL_MAX_INTERVAL_MS,
  SyncPoll,
  type SyncPollDeps,
  trackWindowVisibility,
} from './sync-poll';
export { SYNC_RETRY_DELAY_MS, SyncRetry } from './sync-retry';
export {
  type ClassifiedSyncError,
  classifySyncError,
  describeSyncError,
  isDuplicateKeyError,
  isPermanentRejectionError,
  moreActionable,
  SYNC_IDLE,
  type SyncErrorClassifier,
  type SyncErrorKind,
  type SyncStatusEvent,
} from './sync-status';
export {
  type DeletionOwner,
  type DeletionRecord,
  type DeletionTarget,
  type DrainContext,
  isOwnThread,
  MemoryThreadDeletionStore,
  type ProjectDeletionRecord,
  sameDeletionRecord,
  type ScheduleDeletion,
  ThreadDeletions,
  type ThreadDeletionsDeps,
  type ThreadDeletionStore,
} from './thread-deletions';
export {
  machineTags,
  parseThreadTags,
  projectTags,
  type ThreadMachine,
  type ThreadMeta,
  threadMeta,
  type ThreadProject,
} from './thread-tags';
export {
  type AppendEventInput,
  type CheckpointStore,
  type ConversationPlacement,
  type ConversationRecord,
  type CreateLocalRunInput,
  type ListThreadsFilter,
  MemoryCheckpointStore,
  PLACEMENT_CLOUD,
  PLACEMENT_LOCAL,
  type ProjectRecord,
  type RemoteRun,
  type RemoteThread,
  type RunLogSyncClient,
  sameSyncScope,
  type SyncClock,
  type SyncLogger,
  type SyncScope,
  systemClock,
  type ThreadCreateInput,
  type ThreadMachineInput,
  type ThreadSyncClient,
  type ThreadUpdateInput,
} from './types';
