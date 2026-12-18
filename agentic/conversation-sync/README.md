# @agentic-kit/conversation-sync

Portable conversation sync and restore algorithms built on `@agentic-kit/run-log` and `@agentic-kit/run-log-client`.

## What It Provides

- **Sync lane & scheduling**: `SyncLane`, `SyncPoll`, `trackWindowVisibility`, `SyncRetry`, `coalesceRuns`, `KeyedQueue`
- **Status & error classification**: `SyncStatusEvent`, `SYNC_IDLE`, `moreActionable`, `classifySyncError`, `describeSyncError`
- **Link & hold state machine**: `conversationLink`, `withLink`, `pushLands`, `afterSync`, `afterRename`, `afterMove`, `afterUnlink`, `afterHold`, `afterHoldCleared`, `afterKeep`, `takesListedTitle`, `withRun`, `afterRestore`, `isHeld`, `canKeepHeld`, `isThreadGone`
- **Thread tags & restore target validation**: `projectTags`, `machineTags`, `parseThreadTags`, `threadMeta`, `readThreadIdentity`, `restoreTarget`
- **Tombstones & deletion draining**: `ThreadDeletions`, `MemoryThreadDeletionStore`, `isOwnThread`
- **Push & reconcile**: `ConversationSyncService` (single-flight thread creation, UUID reuse, duplicate-key fallback, abandon-on-race, hold/revive/keep, batch reconcile)
- **Incremental pull & restore**: `ConversationRestoreService` (scoped checkpoints, `CHANGE_OVERLAP_MS`, bounded per-thread retries, tombstone/scope guards, live-session preservation, `shouldKeepLocalSession`, `projectRestoredSession`)
- **Local run-log writer**: `RunLogEventStore`, `RunLogPaused`, `seedRunLogStore`, `RunLogWriter`, `ChatSlots`, `recoverStaleRuns`
- **High-level facade**: `createConversationSync`

No Node builtins, no Electron, no appstash — every persistence, transport, and clock boundary is injected.
