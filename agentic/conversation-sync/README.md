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

## Shutdown

Call `await sync.close()` when discarding a handle. It is terminal and idempotent:
it detaches the facade's status listeners, stops poll and retry timers, and rejects
or skips new work on the handle and its child services. A pull no longer applies
unsettled results once its scope is invalidated. Requests already sent are not
aborted; close waits for admitted work to settle, then flushes and parks open run
logs, including runs that were still opening. The host still owns any external
subscriptions it connects to the facade.

`cancel()` remains nonterminal: it clears background timers and parks currently
open runs without shutting down manual sync. Late status from work already admitted
when cancel ran does not rearm automatic retry. Later work can schedule retries again.

## Link ordering

By default, pull, Keep/revive, and host calls to `nextSyncStep()` share the legacy
process-local counter. A host can instead create a counter with `createSyncOrder()`,
pass it as `order` to `createConversationSync` (or to both standalone push/restore
services), and use `order.next()` when recording a hold in its store. Use one counter
per shared in-memory hold-order domain, not one per thread or per operation. Reuse
it across handle replacements if the store retains its hold stamps. Do not persist
stamps: a hold loaded without a stamp predates every new listing.

## Restore checkpoints and restart

The facade keys checkpoints by user, network, and endpoint. By default a new handle
has an empty memory checkpoint store, so its first incremental pull lists all
threads. Reusing a checkpoint store (or supplying a durable one across process
restarts) resumes from the last safe persisted timestamp, with the usual overlap.

Failed or live-deferred restores pin the stored checkpoint. The running instance
can still advance its in-memory listing cursor and revisit these threads by ID.
Failure counts and live-session deferrals do not persist: a new instance replays
from the safe checkpoint (or lists everything if there is none) with a fresh retry
budget. A full pull also resets the retry budget and establishes a new checkpoint
only when no restore is still failed or deferred. An observed sign-out or scope
switch clears the previous scope's checkpoint; closing a handle does not.

If upgrading with an existing durable checkpoint, run a **one-time full pull**
(`await sync.pull()`) to recover any unchanged threads skipped by an older version
that advanced its checkpoint past failed or deferred restores.
