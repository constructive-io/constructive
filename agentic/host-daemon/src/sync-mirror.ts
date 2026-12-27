// Off-hot-path BackgroundSyncMirror projecting HostChatSnapshot updates into
// deduplicated Pi v3 `agent_event` records via `RunLogProjector` and
// `fitRunLogEntry` (64 KiB transport chunking).
//
// Strictly best-effort and serialized per chat: transient backend outages or
// rejected writes never delay or reject live turns, streaming, or approvals.

import { fitRunLogEntry } from '@agentic-kit/run-log';

import { backoffDelay } from './backoff.js';
import { type HarnessId, isHarnessId } from './contracts.js';
import { type ProjectedSessionEntry, RunLogProjector } from './drivers/index.js';
import type { BackgroundSyncMirror } from './host-engine.js';
import {
  PI_TRANSCRIPT_FORMAT,
  PI_TRANSCRIPT_VERSION,
  type RemoteRun,
  RunLogGql,
  type RunStatus,
} from './run-log-gql.js';
import {
  RunLogEventStore,
  type RunLogStoreClient,
  seedRunLogStore,
} from './run-log-store.js';
import type {
  HostApprovalRequest,
  HostChatSnapshot,
  HostMessage,
  HostToolCall,
  HostWorkspace,
} from './types.js';

export type SyncTranscriptEntry = Parameters<typeof fitRunLogEntry>[0];
export type SyncRunEventRecord = Awaited<ReturnType<RunLogEventStore['append']>>[number];
export type SyncAppendOptions = NonNullable<Parameters<RunLogEventStore['append']>[2]>;

/** Structurally identical to `@agentic-kit/run-log`'s `RunLogAppendStore`. */
export interface SyncRunLogAppendStore {
  append(
    runId: string,
    entries: readonly SyncTranscriptEntry[],
    options?: SyncAppendOptions,
  ): Promise<SyncRunEventRecord[]>;
}

export interface ResolvedRunLogTarget {
  runId: string;
  store: SyncRunLogAppendStore;
}

export type RunLogMirrorStoreResolver = (
  chatId: string,
  snapshot: HostChatSnapshot,
  workspace: HostWorkspace,
) => Promise<ResolvedRunLogTarget | null> | ResolvedRunLogTarget | null;

export interface RunLogGqlMirrorClient extends RunLogStoreClient {
  createRun(input: {
    threadId: string;
    status: RunStatus;
    placement: string;
    startedAt?: string;
  }): Promise<RemoteRun>;
  listRuns(threadId: string): Promise<RemoteRun[]>;
}

export interface RunLogSyncMirrorOptions {
  /** Direct injectable `RunLogAppendStore` (e.g. `MemoryRunLogStore`, `RunLogEventStore`, or mock). */
  store?: SyncRunLogAppendStore;
  /** Optional run ID resolver when using `store` directly (defaults to `chatId`). */
  resolveRunId?: (
    chatId: string,
    snapshot: HostChatSnapshot,
    workspace: HostWorkspace,
  ) => string | Promise<string>;
  /** Dynamic per-chat store resolver returning `{ runId, store }`. */
  resolveStore?: RunLogMirrorStoreResolver;
  /**
   * GraphQL client or `{ endpoint, bearer }` config backed by `RunLogGql` + `RunLogEventStore`.
   * Automatically adopts or creates an `agent_run` per chat and seeds dedup state via `seedRunLogStore`.
   */
  gql?: RunLogGqlMirrorClient | { endpoint: string; bearer: string };
  /** Placement stamped on newly created `agent_run` rows when using `gql` (defaults to `'headless'`). */
  placement?: string;
  /** Optional thread ID resolver when creating/listing runs via `gql` (defaults to `chatId`). */
  resolveThreadId?: (
    chatId: string,
    snapshot: HostChatSnapshot,
    workspace: HostWorkspace,
  ) => string | Promise<string>;
  /** Host machine ID stamped onto `constructive.harness.session` entries when absent on `externalSession`. */
  hostMachineId?: string;
  /** Apply `fitRunLogEntry` 64 KiB chunking before calling `store.append` (defaults to `true`). */
  fitEntries?: boolean;
  /** Optional observer invoked after a batch is written. */
  onSynced?: (info: {
    chatId: string;
    runId: string;
    writtenCount: number;
    records: SyncRunEventRecord[];
  }) => void;
  /** First delay before a failed batch is retried; doubles up to `retryMaxMs` (1s to 60s). */
  retryInitialMs?: number;
  retryMaxMs?: number;
  /** Optional error hook; failures are always caught so sync never blocks the hot path. */
  onError?: (
    error: unknown,
    context: { chatId: string; phase: 'resolve' | 'append' | 'delete' },
  ) => void;
}

export interface RunLogSyncMirror extends BackgroundSyncMirror {
  /** Wait for queued background sync operations (for one chat or all chats) to settle. */
  flush(chatId?: string): Promise<void>;
  /** Inspect projected Pi v3 entries accumulated for a chat. */
  getProjectedEntries(chatId: string): ProjectedSessionEntry[];
}

interface ChatSyncState {
  latest?: { snapshot: HostChatSnapshot; workspace: HostWorkspace };
  statusBehind: boolean;
  retryAttempts: number;
  retryTimer?: NodeJS.Timeout;
  deleted: boolean;
  projector: RunLogProjector;
  setNextEntryId: (id: string) => void;
  chain: Promise<void>;
  emittedHeader: boolean;
  emittedMessageIds: Set<string>;
  emittedToolCallIds: Set<string>;
  emittedToolResultIds: Set<string>;
  emittedApprovalRequestIds: Set<string>;
  pendingApprovalToolIds: Set<string>;
  lastHarnessSessionKey: string | undefined;
  lastHarness: HarnessId | undefined;
  lastRunStatus: RunStatus | undefined;
  pendingEntries: SyncTranscriptEntry[];
  cachedGqlTarget: { runId: string; store: RunLogEventStore } | undefined;
}

const TERMINAL_RUN_STATUSES = new Set<RunStatus>(['succeeded', 'failed', 'cancelled']);

function isGqlClient(
  gql: RunLogGqlMirrorClient | { endpoint: string; bearer: string },
): gql is RunLogGqlMirrorClient {
  return typeof (gql as RunLogGqlMirrorClient).appendEvent === 'function';
}

function normalizeRecordArgs(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return { ...(input as Record<string, unknown>) };
  }
  if (input === undefined) return {};
  return { value: input };
}

function isToolSettled(tool: HostToolCall): boolean {
  return (
    tool.endedAt !== undefined ||
    tool.status === 'ok' ||
    tool.status === 'error' ||
    tool.status === 'denied' ||
    tool.status === 'aborted'
  );
}

type TimelineItem =
  | { kind: 'user'; ts: number; order: 0; seq: number; message: HostMessage }
  | { kind: 'tool_call'; ts: number; order: 1; seq: number; tool: HostToolCall }
  | { kind: 'approval_req'; ts: number; order: 2; seq: number; approval: HostApprovalRequest }
  | { kind: 'tool_result'; ts: number; order: 3; seq: number; tool: HostToolCall }
  | { kind: 'assistant'; ts: number; order: 4; seq: number; message: HostMessage };

function formatApprovalPrompt(approval: HostApprovalRequest): string {
  const parts = [approval.title?.trim(), approval.message?.trim()].filter((p): p is string =>
    Boolean(p),
  );
  if (parts.length === 0) return `${approval.tool} needs approval`;
  const detail = parts.join(' — ');
  return detail.startsWith(approval.tool) ? detail : `${approval.tool}: ${detail}`;
}

/**
 * Create a best-effort, per-chat-serialized `BackgroundSyncMirror` that projects
 * `HostChatSnapshot` state into deduplicated Pi v3 run-log entries (including
 * `constructive.harness.session` metadata) and appends them via a `RunLogAppendStore`
 * or `RunLogGql`/`RunLogEventStore` with 64 KiB `fitRunLogEntry` chunking.
 */
export function createRunLogSyncMirror(opts: RunLogSyncMirrorOptions): RunLogSyncMirror {
  const states = new Map<string, ChatSyncState>();
  const applyFit = opts.fitEntries ?? true;
  const gqlClient: RunLogGqlMirrorClient | undefined = opts.gql
    ? isGqlClient(opts.gql)
      ? opts.gql
      : new RunLogGql(opts.gql)
    : undefined;
  const placement =
    opts.placement ?? (opts.hostMachineId ? `machine:${opts.hostMachineId}` : 'headless');

  const getOrCreateState = (chatId: string): ChatSyncState => {
    let state = states.get(chatId);
    if (!state) {
      let entryCounter = 0;
      let nextExplicitId: string | undefined;
      state = {
        projector: new RunLogProjector({
          sessionId: chatId,
          idGenerator: () => {
            if (nextExplicitId) {
              const id = nextExplicitId;
              nextExplicitId = undefined;
              return id;
            }
            entryCounter += 1;
            return `${chatId}:e:${entryCounter}`;
          },
        }),
        setNextEntryId: (id: string) => {
          nextExplicitId = id;
        },
        chain: Promise.resolve(),
        emittedHeader: false,
        emittedMessageIds: new Set(),
        emittedToolCallIds: new Set(),
        emittedToolResultIds: new Set(),
        emittedApprovalRequestIds: new Set(),
        pendingApprovalToolIds: new Set(),
        lastHarnessSessionKey: undefined,
        lastHarness: undefined,
        lastRunStatus: undefined,
        pendingEntries: [],
        cachedGqlTarget: undefined,
        latest: undefined,
        statusBehind: false,
        retryAttempts: 0,
        retryTimer: undefined,
        deleted: false,
      };
      states.set(chatId, state);
    }
    return state;
  };

  const resolveTarget = async (
    chatId: string,
    state: ChatSyncState,
    snapshot: HostChatSnapshot,
    workspace: HostWorkspace,
  ): Promise<ResolvedRunLogTarget | null> => {
    if (opts.resolveStore) {
      return await opts.resolveStore(chatId, snapshot, workspace);
    }
    if (opts.store) {
      const runId = opts.resolveRunId
        ? await opts.resolveRunId(chatId, snapshot, workspace)
        : chatId;
      return { runId, store: opts.store };
    }
    if (gqlClient) {
      if (state.cachedGqlTarget) {
        return state.cachedGqlTarget;
      }
      const threadId = opts.resolveThreadId
        ? await opts.resolveThreadId(chatId, snapshot, workspace)
        : chatId;
      const existingRuns = await gqlClient.listRuns(threadId);
      const activeRun = [...existingRuns]
        .reverse()
        .find((run) => !TERMINAL_RUN_STATUSES.has(run.status));
      const run =
        activeRun ??
        (await gqlClient.createRun({
          threadId,
          status: 'running',
          placement,
          startedAt: new Date(snapshot.chat.createdAt).toISOString(),
        }));
      const seed = activeRun
        ? await seedRunLogStore(gqlClient, activeRun)
        : { seq: 0, seen: new Set<string>(), headerFirst: true };
      const store = new RunLogEventStore({
        runId: run.id,
        seq: seed.seq,
        seen: seed.seen,
        client: () => gqlClient,
        admit: async () => true,
        onWritten: () => {},
        onRejected: (err) => {
          opts.onError?.(err, { chatId, phase: 'append' });
        },
      });
      state.cachedGqlTarget = { runId: run.id, store };
      return state.cachedGqlTarget;
    }
    return null;
  };

  const projectDeltaEntries = (
    state: ChatSyncState,
    snapshot: HostChatSnapshot,
    workspace: HostWorkspace,
  ): SyncTranscriptEntry[] => {
    const projector = state.projector;
    const beforeCount = projector.getEntries().length;

    if (!state.emittedHeader) {
      state.emittedHeader = true;
      projector.recordSessionHeader(workspace.cwd, {
        id: snapshot.chat.id,
        timestamp: snapshot.chat.createdAt,
      });
    }

    const ext = snapshot.chat.externalSession;
    if (ext && ext.sessionId && isHarnessId(ext.harness)) {
      const hostMachineId = ext.hostMachineId ?? opts.hostMachineId;
      const provider = snapshot.chat.model?.provider;
      const model = snapshot.chat.model?.id;
      const key = `${ext.harness}:${ext.sessionId}:${hostMachineId ?? ''}:${provider ?? ''}:${model ?? ''}` +
        (ext.cwd ? `:${ext.cwd}` : '');
      if (key !== state.lastHarnessSessionKey) {
        const handoffFrom =
          state.lastHarness && state.lastHarness !== ext.harness ? state.lastHarness : undefined;
        state.lastHarnessSessionKey = key;
        state.lastHarness = ext.harness;
        state.setNextEntryId(`${snapshot.chat.id}:hs:${key}`);
        projector.recordHarnessSession(
          {
            harness: ext.harness,
            nativeSessionId: ext.sessionId,
            ...(hostMachineId ? { hostMachineId } : {}),
            ...(ext.cwd ? { cwd: ext.cwd } : {}),
            ...(provider ? { provider } : {}),
            ...(model ? { model } : {}),
            ...(handoffFrom ? { handoffFrom } : {}),
            updatedAt: ext.updatedAt ?? snapshot.chat.updatedAt,
          },
          ext.updatedAt ?? snapshot.chat.updatedAt,
        );
      }
    }

    const timeline: TimelineItem[] = [];
    let seq = 0;

    for (const msg of snapshot.messages) {
      if (state.emittedMessageIds.has(msg.id)) continue;
      if (msg.role === 'user') {
        timeline.push({ kind: 'user', ts: msg.at, order: 0, seq: seq++, message: msg });
      } else if (msg.role === 'assistant') {
        timeline.push({ kind: 'assistant', ts: msg.at, order: 4, seq: seq++, message: msg });
      }
    }

    for (const tool of snapshot.tools) {
      if (!state.emittedToolCallIds.has(tool.id)) {
        timeline.push({ kind: 'tool_call', ts: tool.startedAt, order: 1, seq: seq++, tool });
      }
      if (!state.emittedToolResultIds.has(tool.id) && isToolSettled(tool)) {
        timeline.push({
          kind: 'tool_result',
          ts: tool.endedAt ?? tool.startedAt,
          order: 3,
          seq: seq++,
          tool,
        });
      }
    }

    for (const approval of snapshot.pendingApprovals) {
      if (state.emittedApprovalRequestIds.has(approval.id)) continue;
      timeline.push({
        kind: 'approval_req',
        ts: approval.createdAt,
        order: 2,
        seq: seq++,
        approval,
      });
    }

    timeline.sort((a, b) => a.ts - b.ts || a.order - b.order || a.seq - b.seq);

    const provider = snapshot.chat.model?.provider;
    const model = snapshot.chat.model?.id;

    for (const item of timeline) {
      if (item.kind === 'user') {
        state.emittedMessageIds.add(item.message.id);
        state.setNextEntryId(`${snapshot.chat.id}:msg:${item.message.id}`);
        if (item.message.steered) {
          projector.recordSteer(item.message.text, item.message.at);
        } else {
          projector.recordUserPrompt(item.message.text, undefined, item.message.at);
        }
        continue;
      }

      if (item.kind === 'tool_call') {
        state.emittedToolCallIds.add(item.tool.id);
        state.setNextEntryId(`${snapshot.chat.id}:tc:${item.tool.id}`);
        projector.recordAssistantTurn({
          toolCalls: [
            {
              id: item.tool.id,
              name: item.tool.name,
              arguments: normalizeRecordArgs(item.tool.input),
            },
          ],
          stopReason: 'toolUse',
          ...(provider ? { provider } : {}),
          ...(model ? { model } : {}),
          timestamp: item.tool.startedAt,
        });
        continue;
      }

      if (item.kind === 'approval_req') {
        state.emittedApprovalRequestIds.add(item.approval.id);
        const toolCallId = item.approval.toolCallId ?? item.approval.id;
        state.pendingApprovalToolIds.add(toolCallId);
        state.setNextEntryId(`${snapshot.chat.id}:ap-req:${item.approval.id}`);
        projector.recordApprovalRequest({
          toolCallId,
          prompt: formatApprovalPrompt(item.approval),
          toolName: item.approval.tool,
          reason: item.approval.message || item.approval.title,
          desktopOnly: item.approval.desktopOnly,
          timestamp: item.approval.createdAt,
        });
        continue;
      }

      if (item.kind === 'tool_result') {
        if (state.pendingApprovalToolIds.has(item.tool.id)) {
          state.pendingApprovalToolIds.delete(item.tool.id);
          state.setNextEntryId(`${snapshot.chat.id}:ap-res:${item.tool.id}`);
          projector.recordApprovalResolution({
            toolCallId: item.tool.id,
            outcome:
              item.tool.status === 'aborted'
                ? 'stopped'
                : item.tool.status === 'denied'
                  ? 'rejected'
                  : 'approved',
            timestamp: item.tool.endedAt ?? snapshot.chat.updatedAt,
          });
        }
        state.emittedToolResultIds.add(item.tool.id);
        state.setNextEntryId(`${snapshot.chat.id}:tr:${item.tool.id}`);
        projector.recordToolResult({
          toolCallId: item.tool.id,
          toolName: item.tool.name,
          output: item.tool.output,
          isError: Boolean(
            item.tool.isError || item.tool.status === 'error' || item.tool.status === 'denied',
          ),
          timestamp: item.tool.endedAt ?? item.tool.startedAt,
        });
        continue;
      }

      if (item.kind === 'assistant') {
        state.emittedMessageIds.add(item.message.id);
        state.setNextEntryId(`${snapshot.chat.id}:msg:${item.message.id}`);
        projector.recordAssistantTurn({
          ...(item.message.text ? { text: item.message.text } : {}),
          ...(item.message.thinking ? { thinking: item.message.thinking } : {}),
          stopReason: item.message.interrupted ? 'aborted' : 'stop',
          ...(provider ? { provider } : {}),
          ...(model ? { model } : {}),
          timestamp: item.message.at,
        });
        if (item.message.interrupted) {
          state.setNextEntryId(`${snapshot.chat.id}:stop:${item.message.id}`);
          projector.recordStop(item.message.at);
        }
      }
    }

    return projector
      .getEntries()
      .slice(beforeCount)
      .map((entry) => entry as unknown as SyncTranscriptEntry);
  };

  const enqueueForChat = (
    chatId: string,
    task: (state: ChatSyncState) => Promise<void>,
  ): Promise<void> => {
    const state = getOrCreateState(chatId);
    const next = state.chain.then(() => task(state));
    // Never leave the chain rejected so future sync ticks always proceed.
    state.chain = next.catch(() => {});
    return state.chain;
  };

  const clearRetry = (state: ChatSyncState): void => {
    clearTimeout(state.retryTimer);
    state.retryTimer = undefined;
  };

  // A chat that goes quiet after a failure gets no further snapshot, so the
  // batch needs its own way back.
  const scheduleRetry = (chatId: string, state: ChatSyncState): void => {
    if (state.retryTimer || state.deleted) return;
    const delay = backoffDelay(state.retryAttempts, opts.retryInitialMs, opts.retryMaxMs);
    state.retryAttempts += 1;
    state.retryTimer = setTimeout(() => {
      state.retryTimer = undefined;
      // `latest` is read when the task runs: the last snapshot written before this
      // turn in the queue, so the retry neither overtakes nor undoes one.
      void enqueueForChat(chatId, (queued) =>
        write(chatId, queued, queued.latest.snapshot, queued.latest.workspace),
      );
    }, delay);
    state.retryTimer.unref?.();
  };

  const write = async (
    chatId: string,
    state: ChatSyncState,
    snapshot: HostChatSnapshot,
    workspace: HostWorkspace,
  ): Promise<void> => {
    state.latest = { snapshot, workspace };
    const waiting = snapshot.pendingApprovals.length > 0;
    const desiredStatus: RunStatus = waiting ? 'waiting' : snapshot.activeTurnId ? 'running' : 'idle';
    const fresh = projectDeltaEntries(state, snapshot, workspace);
    if (fresh.length > 0) {
      state.pendingEntries.push(...fresh);
    }
    if (state.pendingEntries.length === 0 && !state.statusBehind &&
        (!gqlClient || !state.cachedGqlTarget || state.lastRunStatus === desiredStatus)) return;

    let target: ResolvedRunLogTarget | null;
    try {
      target = await resolveTarget(chatId, state, snapshot, workspace);
    } catch (err) {
      opts.onError?.(err, { chatId, phase: 'resolve' });
      scheduleRetry(chatId, state);
      return;
    }
    if (!target) return;

    let fitted: SyncTranscriptEntry[];
    try {
      fitted = applyFit
        ? state.pendingEntries.flatMap((entry) => fitRunLogEntry(entry))
        : state.pendingEntries.slice();
    } catch (err) {
      opts.onError?.(err, { chatId, phase: 'append' });
      return;
    }

    try {
      const records = fitted.length
        ? await target.store.append(target.runId, fitted, {
          transcriptFormat: PI_TRANSCRIPT_FORMAT,
          transcriptVersion: PI_TRANSCRIPT_VERSION,
        })
        : [];
      state.pendingEntries = [];
      state.statusBehind = false;
      if (gqlClient && state.cachedGqlTarget) {
        if (state.lastRunStatus !== desiredStatus) {
          try {
            try {
              await gqlClient.updateRun(state.cachedGqlTarget.runId, {
                status: desiredStatus,
                ...(waiting ? { statusReason: 'approval', statusNote: 'Waiting for tool approval' } : {}),
              });
            } catch (metaErr) {
              if (!waiting) throw metaErr;
              // Fall back to status-only update when the remote schema lacks statusReason/statusNote.
              await gqlClient.updateRun(state.cachedGqlTarget.runId, {
                status: desiredStatus,
              });
            }
            state.lastRunStatus = desiredStatus;
          } catch (err) {
            state.statusBehind = true;
            // A lost response may still have been applied, so the server's status is unknown.
            state.lastRunStatus = undefined;
            opts.onError?.(err, { chatId, phase: 'append' });
          }
        }
      }
      if (state.statusBehind) {
        scheduleRetry(chatId, state);
      } else {
        state.retryAttempts = 0;
        clearRetry(state);
      }
      if (fitted.length === 0) return;
      opts.onSynced?.({
        chatId,
        runId: target.runId,
        writtenCount: records.length,
        records,
      });
    } catch (err) {
      opts.onError?.(err, { chatId, phase: 'append' });
      scheduleRetry(chatId, state);
    }
  };

  const sync = (snapshot: HostChatSnapshot, workspace: HostWorkspace): Promise<void> => {
    const chatId = snapshot.chat.id;
    return enqueueForChat(chatId, (state) => write(chatId, state, snapshot, workspace));
  };

  return {
    onSnapshotChanged: sync,

    onChatDeleted(chatId: string): Promise<void> {
      const existing = states.get(chatId);
      if (!existing) return Promise.resolve();
      existing.deleted = true;
      clearRetry(existing);
      const finish = existing.chain.then(async () => {
        const gqlTarget = existing.cachedGqlTarget;
        states.delete(chatId);
        if (gqlClient && gqlTarget) {
          try {
            await gqlClient.updateRun(gqlTarget.runId, {
              status: 'succeeded',
              finishedAt: new Date().toISOString(),
            });
          } catch (err) {
            opts.onError?.(err, { chatId, phase: 'delete' });
          }
        }
      });
      existing.chain = finish.catch(() => {});
      return existing.chain;
    },

    async flush(chatId?: string): Promise<void> {
      if (chatId !== undefined) {
        const state = states.get(chatId);
        if (state) await state.chain;
        return;
      }
      await Promise.all([...states.values()].map((s) => s.chain));
    },

    getProjectedEntries(chatId: string): ProjectedSessionEntry[] {
      return states.get(chatId)?.projector.getEntries() ?? [];
    },
  };
}
