import { type RunEventRecord, type TranscriptEntry } from '@agentic-kit/run-log';

import {
  createSyncOrder,
  afterHold,
  afterHoldCleared,
  afterKeep,
  afterSync,
  conversationLink,
  type ConversationRecord,
  createConversationSync,
  type ProjectRecord,
  pushLands,
  recoverStaleRuns,
  type RemoteRun,
  type RemoteThread,
  RunLogEventStore,
  RunLogPaused,
  type RunLogSyncClient,
  RunLogWriter,
  type SyncScope,
  type SyncStatusEvent,
  type ThreadSyncClient,
  type UnifiedConversationStore,
  withLink,
  withRun,
} from '../src';

const scope: SyncScope = { userId: 'user-1', network: 'prod' };

function makeEntry(id: string, text: string): TranscriptEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:01.000Z',
    message: { role: 'user', content: text },
  };
}

function makeFakeRunLogClient() {
  const runs = new Map<string, RemoteRun>();
  const events = new Map<string, RunEventRecord[]>();
  let nextRunId = 1;
  let injectSeqConflictOnce = false;

  const client: RunLogSyncClient & {
    runs: Map<string, RemoteRun>;
    events: Map<string, RunEventRecord[]>;
    triggerConflictOnce(): void;
  } = {
    runs,
    events,
    triggerConflictOnce() {
      injectSeqConflictOnce = true;
    },
    async getRun(runId) {
      return runs.get(runId) ?? null;
    },
    async listRuns(threadId) {
      return [...runs.values()].filter((r) => r.threadId === threadId);
    },
    async listChangedRuns() {
      return [...runs.values()].map((r) => ({ id: r.id, threadId: r.threadId }));
    },
    async createRun(input) {
      const id = `run-${nextRunId++}`;
      const run: RemoteRun = {
        id,
        threadId: input.threadId,
        status: input.status,
        placement: input.placement,
        lastEventSeq: 0,
        updatedAt: input.startedAt,
      };
      runs.set(id, run);
      events.set(id, []);
      return run;
    },
    async updateRun(runId, patch) {
      const run = runs.get(runId);
      if (!run) return;
      runs.set(runId, {
        ...run,
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.lastEventSeq !== undefined ? { lastEventSeq: patch.lastEventSeq } : {}),
      });
    },
    async appendEvent(input) {
      const list = events.get(input.runId) ?? [];
      if (injectSeqConflictOnce) {
        injectSeqConflictOnce = false;
        // Simulate another writer having taken seq 1
        list.push({
          runId: input.runId,
          seq: input.seq,
          recordedAt: input.recordedAt,
          transcriptFormat: input.transcriptFormat,
          transcriptVersion: input.transcriptVersion,
          entry: makeEntry('remote-other', 'from another writer'),
        });
        events.set(input.runId, list);
        throw new Error('duplicate key value violates unique constraint agent_run_event_run_id_seq_key');
      }
      if (list.some((r) => r.seq === input.seq)) {
        throw new Error('duplicate key value violates unique constraint agent_run_event_run_id_seq_key');
      }
      list.push({
        runId: input.runId,
        seq: input.seq,
        recordedAt: input.recordedAt,
        transcriptFormat: input.transcriptFormat,
        transcriptVersion: input.transcriptVersion,
        entry: input.entry,
      });
      events.set(input.runId, list);
    },
    async read(runId, opts) {
      const list = events.get(runId) ?? [];
      const after = opts?.afterSeq ?? 0;
      const records = list.filter((r) => r.seq > after);
      const lastSeq = records.at(-1)?.seq ?? after;
      return { records, cursor: { afterSeq: lastSeq } };
    },
  };
  return client;
}

describe('RunLogEventStore', () => {
  it('deduplicates entries, catches up on seq conflicts, and pauses when client is null', async () => {
    const client = makeFakeRunLogClient();
    const run = await client.createRun({
      threadId: 't-1',
      status: 'pending',
      placement: 'local',
      startedAt: '2026-01-01T00:00:00.000Z',
    });

    let activeClient: RunLogSyncClient | null = null;
    let writtenCount = 0;
    const store = new RunLogEventStore({
      runId: run.id,
      seq: 0,
      seen: new Set(),
      client: () => activeClient,
      admit: async () => true,
      onWritten: () => {
        writtenCount += 1;
      },
    });

    // Null client throws RunLogPaused
    await expect(store.append(run.id, [makeEntry('e1', 'hi')])).rejects.toBeInstanceOf(
      RunLogPaused
    );

    // Enable client and inject one seq conflict -> catches up and writes at seq 2
    activeClient = client;
    client.triggerConflictOnce();
    const written = await store.append(run.id, [makeEntry('e1', 'hi')]);
    expect(written).toHaveLength(1);
    expect(written[0].seq).toBe(2);
    expect(store.lastSeq).toBe(2);
    expect(writtenCount).toBe(1);

    // Duplicate append is a no-op
    expect(await store.append(run.id, [makeEntry('e1', 'hi')])).toEqual([]);

    // If updateRun fails after appendEvent succeeds, retrying the same batch advances lastEventSeq
    let failUpdateOnce = true;
    const origUpdate = client.updateRun.bind(client);
    client.updateRun = async (id, patch) => {
      if (failUpdateOnce) {
        failUpdateOnce = false;
        throw new Error('transient updateRun failure');
      }
      return origUpdate(id, patch);
    };
    await expect(store.append(run.id, [makeEntry('e2', 'cursor retry')])).rejects.toThrow(
      'transient updateRun failure'
    );
    expect(client.runs.get(run.id)?.lastEventSeq).toBe(2);
    // Retrying with the same (now seen) entry commits the pending cursor update
    await store.append(run.id, [makeEntry('e2', 'cursor retry')]);
    expect(client.runs.get(run.id)?.lastEventSeq).toBe(3);
  });
});

describe('RunLogWriter & recoverStaleRuns', () => {
  it('mints a run, drives running/idle transitions, pauses on handoff, parks, and recovers stale runs', async () => {
    const runClient = makeFakeRunLogClient();
    const chats = new Map<string, ConversationRecord>([
      [
        'c-1',
        {
          id: 'c-1',
          title: 'Local chat',
          remoteId: 't-1',
          ownerId: scope.userId,
          syncedAt: 100,
        },
      ],
    ]);

    const closedSessions: string[] = [];
    const claimedMachines: string[] = [];
    const statuses: SyncStatusEvent[] = [];

    const conversations = {
      get: (id: string) => chats.get(id),
      all: () => [...chats.values()],
      setRunLog: (id: string, runId: string | null, threadId?: string) => {
        const chat = chats.get(id);
        if (!chat) return undefined;
        const next = withRun(conversationLink(chat), runId, threadId);
        if (!next) return undefined;
        const updated = withLink(chat, next);
        chats.set(id, updated);
        return updated;
      },
    };

    const writer = new RunLogWriter({
      conversations,
      chatSync: {
        ensureThread: async () => 't-1',
        settleGoneThread: async () => 'unchanged',
        claimThreadMachine: async (id) => {
          claimedMachines.push(id);
        },
      },
      authorizeRun: () => ({ client: runClient, userId: scope.userId }),
      onStatus: (e) => statuses.push(e),
      closeSession: (id) => closedSessions.push(id),
    });

    const opened = await writer.open('c-1');
    expect(opened).not.toBeNull();
    expect(chats.get('c-1')?.runId).toBe(opened!.runId);

    // Turn start transitions run to running and claims host machine
    writer.onEvent('c-1', { type: 'agent_start' });
    await writer.flush('c-1');
    expect(runClient.runs.get(opened!.runId)?.status).toBe('running');
    expect(claimedMachines).toEqual(['c-1']);

    // Simulate handoff to cloud -> next turn drops local appends and reports handoff once
    runClient.runs.set(opened!.runId, {
      ...runClient.runs.get(opened!.runId)!,
      placement: 'cloud',
    });
    writer.onEvent('c-1', { type: 'agent_start' });
    const dropped = await opened!.store.append(opened!.runId, [makeEntry('e-drop', 'ignored')]);
    expect(dropped).toEqual([]);
    expect(statuses.some((s) => s.kind === 'error' && s.message.includes('executing remotely'))).toBe(
      true
    );

    // Link change during an active turn defers close until agent_settled
    chats.set('c-1', { ...chats.get('c-1')!, remoteId: 't-new' });
    writer.linkChanged('c-1');
    expect(closedSessions).toEqual([]);
    writer.onEvent('c-1', { type: 'agent_settled' });
    expect(closedSessions).toEqual(['c-1']);

    await writer.parkAll();

    // Stale run recovery parks orphaned local running run to idle
    const staleRun = await runClient.createRun({
      threadId: 't-stale',
      status: 'running',
      placement: 'local',
      startedAt: '2026-01-01T00:00:00.000Z',
    });
    chats.set('c-stale', {
      id: 'c-stale',
      title: 'Stale',
      remoteId: 't-stale',
      runId: staleRun.id,
    });
    await recoverStaleRuns(
      {
        conversations,
        authorizeRun: () => ({ client: runClient, userId: scope.userId }),
      },
      () => false
    );
    expect(runClient.runs.get(staleRun.id)?.status).toBe('idle');
  });
});

describe('createConversationSync facade', () => {
  it('wires deletions, push, run-log flush, and restore end-to-end through one lane', async () => {
    const chats = new Map<string, ConversationRecord>([
      ['c-1', { id: 'c-1', title: 'Draft', scope }],
    ]);
    const projects = new Map<string, ProjectRecord>();
    const sessionFiles = new Map<string, string>();
    const remoteThreads = new Map<string, RemoteThread>();
    const runClient = makeFakeRunLogClient();

    const conversations: UnifiedConversationStore = {
      get: (id) => chats.get(id),
      all: () => [...chats.values()],
      setDirty: (id, dirty) => {
        const c = chats.get(id);
        if (c) chats.set(id, { ...c, dirty });
      },
      applySyncState: (id, input) => {
        const c = chats.get(id);
        if (!c || !pushLands(c, input.startedFrom)) return false;
        const next = withLink(
          c,
          afterSync(conversationLink(c), input.remoteId, input.syncedAt, false)
        );
        chats.set(id, { ...next, ownerId: input.ownerId });
        return true;
      },
      holdSync: (id, start) => {
        const c = chats.get(id);
        if (!c || !pushLands(c, start)) return false;
        const held = afterHold(conversationLink(c));
        if (!held) return false;
        chats.set(id, withLink(c, held));
        return true;
      },
      clearSyncHold: (id, threadId) => {
        const c = chats.get(id);
        if (!c) return false;
        const next = afterHoldCleared(conversationLink(c), threadId);
        if (!next) return false;
        chats.set(id, withLink(c, next));
        return true;
      },
      keepHeld: async (id, threadId, retire) => {
        const c = chats.get(id);
        if (!c) return false;
        const next = afterKeep(conversationLink(c), threadId);
        if (!next) return false;
        if (threadId) await retire([threadId]);
        chats.set(id, withLink(c, next));
        return true;
      },
      adoptRemoteTitle: () => false,
      upsertRestored: (input) => {
        chats.set(input.id, { ...input });
      },
      setRunLog: (id, runId, threadId) => {
        const c = chats.get(id);
        if (!c) return undefined;
        const next = withRun(conversationLink(c), runId, threadId);
        if (!next) return undefined;
        const updated = withLink(c, next);
        chats.set(id, updated);
        return updated;
      },
    };

    const threadClient: ThreadSyncClient = {
      createThread: async (input) => {
        const id = input.id ?? `t-${remoteThreads.size + 1}`;
        remoteThreads.set(id, {
          id,
          title: input.title ?? null,
          ownerId: scope.userId,
          tags: input.tags ?? [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        });
        return { id };
      },
      updateThread: async (id, input) => {
        const existing = remoteThreads.get(id);
        if (!existing) return false;
        remoteThreads.set(id, {
          ...existing,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
        });
        return true;
      },
      getThread: async (id) => remoteThreads.get(id) ?? null,
      listThreads: async () => [...remoteThreads.values()],
      deleteThread: async (id) => remoteThreads.delete(id),
    };

    const handle = createConversationSync({
      order: createSyncOrder(),
      getTarget: () => ({
        scope,
        endpointKey: 'https://api.test',
        threads: threadClient,
        runs: runClient,
      }),
      conversations,
      projects: {
        get: (id) => projects.get(id),
        list: () => [...projects.values()],
        hasStoredProject: (id) => projects.has(id),
        currentScope: () => scope,
        createRestoredProject: async (input) => {
          const p: ProjectRecord = { id: input.projectId ?? 'p-1', name: input.name };
          projects.set(p.id, p);
          return p;
        },
      },
      localSessions: {
        read: (key) => sessionFiles.get(key) ?? '',
        write: ({ conversationId, jsonl }) => {
          const key = `session://${conversationId}`;
          sessionFiles.set(key, jsonl);
          return key;
        },
      },
    });

    await handle.syncAll();
    expect(chats.get('c-1')?.remoteId).toBe('t-1');
    expect(handle.status()).toEqual({ kind: 'idle' });
    await handle.cancel();
  });
});
