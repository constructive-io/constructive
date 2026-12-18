import type { RunLogReadStore, TranscriptEntry } from '@agentic-kit/run-log';
import type { RunPatch, RunStatus } from '@agentic-kit/run-log-client';

export const PLACEMENT_LOCAL = 'local' as const;
export const PLACEMENT_CLOUD = 'cloud' as const;

export type ConversationPlacement = typeof PLACEMENT_LOCAL | typeof PLACEMENT_CLOUD | (string & {});

/** Workspace boundary that a conversation, project, tombstone, or checkpoint belongs to. */
export interface SyncScope {
  userId: string;
  network: string;
}

export function sameSyncScope(
  a: SyncScope | null | undefined,
  b: SyncScope | null | undefined
): boolean {
  return !!a && !!b && a.userId === b.userId && a.network === b.network;
}

/** Minimal clock seam so tests and hosts can inject deterministic time. */
export interface SyncClock {
  now(): number;
}

export const systemClock: SyncClock = {
  now: () => Date.now(),
};

/** Optional structured logger; defaults to silent no-ops when omitted. */
export interface SyncLogger {
  info?(message: string): void;
  warn?(message: string): void;
}

/** Minimal local conversation record needed by push, restore, and run-log writer. */
export interface ConversationRecord {
  id: string;
  title: string;
  projectId?: string;
  scope?: SyncScope;
  ownerId?: string;
  placement?: ConversationPlacement;
  createdAt?: number;
  updatedAt?: number;
  remoteId?: string;
  syncHold?: 'thread-gone';
  runId?: string;
  syncedAt?: number;
  dirty?: boolean;
  titlePending?: boolean;
  sessionKey?: string;
}

/** Minimal project record needed for tagging threads and resolving restore targets. */
export interface ProjectRecord {
  id: string;
  name: string;
  databaseId?: string;
  cwd?: string;
}

/** Minimal thread row returned by a remote thread transport (GraphQL or adapter). */
export interface RemoteThread {
  id: string;
  title?: string | null;
  tags?: readonly string[] | null;
  ownerId?: string | null;
  machineId?: string | null;
  agentMode?: string | null;
  createdAt: string;
  updatedAt?: string;
}

/** Minimal run row returned by a remote run-log transport. */
export interface RemoteRun {
  id: string;
  threadId: string;
  status: RunStatus;
  placement?: string | null;
  lastEventSeq?: number | null;
  createdAt?: string;
  updatedAt: string;
}

export interface ThreadMachineInput {
  machineId: string;
  agentMode: string;
}

export interface ThreadCreateInput {
  id?: string;
  title: string;
  tags: string[];
  machine?: ThreadMachineInput;
  databaseId?: string;
}

export interface ThreadUpdateInput {
  title?: string;
  tags: string[];
  machine?: ThreadMachineInput | null;
}

export interface ListThreadsFilter {
  changedSince?: string;
  ids?: readonly string[];
}

export interface ThreadSyncClient {
  createThread(input: ThreadCreateInput): Promise<Pick<RemoteThread, 'id'>>;
  updateThread(threadId: string, input: ThreadUpdateInput): Promise<boolean>;
  getThread(threadId: string): Promise<RemoteThread | null>;
  listThreads(filter?: ListThreadsFilter): Promise<RemoteThread[]>;
  deleteThread(threadId: string): Promise<string | boolean | void>;
}

export interface AppendEventInput {
  runId: string;
  seq: number;
  recordedAt: string;
  transcriptFormat: string;
  transcriptVersion: number;
  entry: TranscriptEntry;
}

export interface CreateLocalRunInput {
  threadId: string;
  status: RunStatus;
  placement: string;
  startedAt: string;
}

export interface RunLogSyncClient extends RunLogReadStore {
  getRun(runId: string): Promise<RemoteRun | null>;
  listRuns(threadId: string): Promise<RemoteRun[]>;
  listChangedRuns(changedSince: string): Promise<Pick<RemoteRun, 'id' | 'threadId'>[]>;
  createRun(input: CreateLocalRunInput): Promise<RemoteRun>;
  updateRun(runId: string, patch: RunPatch & { lastEventSeq?: number }): Promise<void>;
  appendEvent(input: AppendEventInput): Promise<void>;
}

/** Durable or in-memory checkpoint store for incremental pull cursors, keyed by scope. */
export interface CheckpointStore {
  get(scopeKey: string): Promise<number | null> | number | null;
  set(scopeKey: string, changedSince: number | null): Promise<void> | void;
  clear(scopeKey?: string): Promise<void> | void;
}

export class MemoryCheckpointStore implements CheckpointStore {
  private values = new Map<string, number>();

  get(scopeKey: string): number | null {
    return this.values.get(scopeKey) ?? null;
  }

  set(scopeKey: string, changedSince: number | null): void {
    if (changedSince === null) this.values.delete(scopeKey);
    else this.values.set(scopeKey, changedSince);
  }

  clear(scopeKey?: string): void {
    if (scopeKey === undefined) this.values.clear();
    else this.values.delete(scopeKey);
  }
}

export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}
