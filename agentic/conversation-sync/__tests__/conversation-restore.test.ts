import { type RunEventRecord, wrapEntry } from '@agentic-kit/run-log';

import {
  createSyncOrder,
  CHANGE_OVERLAP_MS,
  ConversationRestoreService,
  type ConversationRecord,
  type LocalSessionStore,
  MAX_RESTORE_ATTEMPTS,
  MemoryCheckpointStore,
  MemoryThreadDeletionStore,
  type ProjectRecord,
  type RemoteRun,
  type RemoteThread,
  type RestoreConversationStorePort,
  type RestoreProjectStorePort,
  type RunLogSyncClient,
  type SyncScope,
  ThreadDeletions,
  type ThreadSyncClient,
} from '../src';

const scopeA: SyncScope = { userId: 'user-1', network: 'prod' };
const scopeB: SyncScope = { userId: 'user-2', network: 'prod' };

function makeRunRecords(runId: string, entries: Array<{ id: string; text: string }>): RunEventRecord[] {
  const header = wrapEntry({
    runId,
    seq: 1,
    entry: {
      type: 'session',
      version: 3,
      id: runId,
      timestamp: '2026-01-01T00:00:00.000Z',
      cwd: '/tmp/project',
    },
    recordedAt: '2026-01-01T00:00:00.000Z',
  });
  const rest = entries.map((e, idx) =>
    wrapEntry({
      runId,
      seq: idx + 2,
      entry: {
        type: 'message',
        id: e.id,
        parentId: idx === 0 ? null : entries[idx - 1].id,
        timestamp: '2026-01-01T00:00:01.000Z',
        message: { role: 'user', content: e.text },
      },
      recordedAt: '2026-01-01T00:00:01.000Z',
    })
  );
  return [header, ...rest];
}

function makeHarness() {
  const chats = new Map<string, ConversationRecord>();
  const projects = new Map<string, ProjectRecord>();
  const sessionFiles = new Map<string, string>();
  let currentScope: SyncScope = scopeA;

  const conversations: RestoreConversationStorePort = {
    get: (id) => chats.get(id),
    all: () => [...chats.values()],
    clearSyncHold: (id) => {
      const c = chats.get(id);
      if (!c) return false;
      const copy = { ...c };
      delete copy.syncHold;
      chats.set(id, copy);
      return true;
    },
    adoptRemoteTitle: (id, _threadId, title) => {
      const c = chats.get(id);
      if (!c || c.titlePending || c.title === title) return false;
      chats.set(id, { ...c, title });
      return true;
    },
    upsertRestored: (input) => {
      chats.set(input.id, { ...input });
    },
  };

  const projectStore: RestoreProjectStorePort = {
    get: (id) => projects.get(id),
    list: () => [...projects.values()],
    hasStoredProject: (id) => projects.has(id),
    currentScope: () => currentScope,
    createRestoredProject: async (input) => {
      const id = input.projectId ?? `proj-${projects.size + 1}`;
      const record: ProjectRecord = {
        id,
        name: input.name,
        databaseId: input.databaseId,
        cwd: `/restored/${input.dirName}`,
      };
      projects.set(id, record);
      return record;
    },
  };

  const localSessions: LocalSessionStore = {
    read: (key) => sessionFiles.get(key) ?? '',
    write: ({ conversationId, jsonl }) => {
      const key = `session://${conversationId}`;
      sessionFiles.set(key, jsonl);
      return key;
    },
  };

  return {
    chats,
    projects,
    sessionFiles,
    conversations,
    projectStore,
    localSessions,
    setScope: (s: SyncScope) => {
      currentScope = s;
    },
  };
}

describe('ConversationRestoreService', () => {
  it('restores remote threads, preserves live/unsynced local sessions, and skips pending deletions', async () => {
    const h = makeHarness();
    const projUuid = '11111111-1111-1111-1111-111111111111';
    const deletionStore = new MemoryThreadDeletionStore();
    const deletions = new ThreadDeletions({
      store: deletionStore,
      getDrainContext: () => null,
    });
    await deletions.record([{ kind: 'thread', threadId: 't-deleted' }], scopeA);

    // Pre-existing conversation with a live session must not be overwritten
    h.chats.set('t-live', {
      id: 't-live',
      remoteId: 't-live',
      title: 'Live chat',
      ownerId: scopeA.userId,
      sessionKey: 'session://t-live',
    });
    h.sessionFiles.set('session://t-live', 'original-live-content\n');

    const remoteThreads: RemoteThread[] = [
      {
        id: 't-restore',
        title: 'Remote work',
        ownerId: scopeA.userId,
        tags: [`project:${projUuid}`, 'name:Restored App'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:05.000Z',
      },
      {
        id: 't-deleted',
        title: 'Should be skipped',
        ownerId: scopeA.userId,
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:05.000Z',
      },
      {
        id: 't-live',
        title: 'Live chat updated',
        ownerId: scopeA.userId,
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:05.000Z',
      },
    ];

    const runsByThread: Record<string, RemoteRun[]> = {
      't-restore': [
        {
          id: 'run-1',
          threadId: 't-restore',
          status: 'idle',
          placement: 'local',
          updatedAt: '2026-01-01T00:00:05.000Z',
        },
      ],
      't-live': [
        {
          id: 'run-live',
          threadId: 't-live',
          status: 'idle',
          placement: 'local',
          updatedAt: '2026-01-01T00:00:05.000Z',
        },
      ],
    };

    const recordsByRun: Record<string, RunEventRecord[]> = {
      'run-1': makeRunRecords('run-1', [{ id: 'm1', text: 'hello world' }]),
      'run-live': makeRunRecords('run-live', [{ id: 'm2', text: 'remote live' }]),
    };

    const threadsClient: Pick<ThreadSyncClient, 'listThreads'> = {
      listThreads: async () => remoteThreads,
    };
    const runLogClient: Pick<RunLogSyncClient, 'listRuns' | 'listChangedRuns' | 'read'> = {
      listRuns: async (threadId) => runsByThread[threadId] ?? [],
      listChangedRuns: async () => [],
      read: async (runId) => ({ records: recordsByRun[runId] ?? [], cursor: { afterSeq: 0 } }),
    };

    const restoredEvents: string[][] = [];
    const restore = new ConversationRestoreService({
      order: createSyncOrder(),
      conversations: h.conversations,
      projects: h.projectStore,
      deletions,
      localSessions: h.localSessions,
      getClients: () => ({
        threads: threadsClient,
        runLog: runLogClient,
        scope: scopeA,
        scopeKey: 'user-1::prod',
      }),
      isSessionLive: (id) => id === 't-live',
      onRestored: (ids) => restoredEvents.push(ids),
    });

    const ids = await restore.pull();
    expect(ids).toEqual(['t-restore']);
    expect(restoredEvents).toEqual([['t-restore']]);
    expect(h.chats.get('t-restore')?.projectId).toBe(projUuid);
    expect(h.projects.get(projUuid)?.name).toBe('Restored App');
    expect(h.sessionFiles.get('session://t-restore')).toContain('hello world');
    expect(h.chats.has('t-deleted')).toBe(false);
    // Live session transcript was not clobbered, though remote title was adopted
    expect(h.sessionFiles.get('session://t-live')).toBe('original-live-content\n');
    expect(h.chats.get('t-live')?.title).toBe('Live chat updated');

    // Second pull sees local session already has all remote entries -> skipped
    expect(await restore.pull()).toEqual([]);
  });

  it('uses overlap checkpoints for incremental pullChanged, retries failed threads, and resets on scope change', async () => {
    const h = makeHarness();
    const checkpoints = new MemoryCheckpointStore();
    const deletions = new ThreadDeletions({
      store: new MemoryThreadDeletionStore(),
      getDrainContext: () => null,
    });

    let now = 1_700_000_000_000;
    let activeScope = scopeA;
    let activeScopeKey = 'user-1::prod';
    const seenFilters: Array<{ changedSince?: string; ids?: readonly string[] } | undefined> = [];
    let failCount = 0;

    const flakyThread: RemoteThread = {
      id: 't-flaky',
      title: 'Flaky',
      ownerId: scopeA.userId,
      tags: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:05.000Z',
    };

    const threadsClient: Pick<ThreadSyncClient, 'listThreads'> = {
      listThreads: async (filter) => {
        seenFilters.push(filter);
        if (!filter) return [flakyThread];
        if (filter.ids?.includes('t-flaky')) return [flakyThread];
        return [];
      },
    };
    const runLogClient: Pick<RunLogSyncClient, 'listRuns' | 'listChangedRuns' | 'read'> = {
      listRuns: async () => {
        failCount += 1;
        if (failCount <= MAX_RESTORE_ATTEMPTS) throw new Error('transient read error');
        return [
          {
            id: 'r-ok',
            threadId: 't-flaky',
            status: 'idle',
            placement: 'local',
            updatedAt: '2026-01-01T00:00:05.000Z',
          },
        ];
      },
      listChangedRuns: async () => [],
      read: async () => ({
        records: makeRunRecords('r-ok', [{ id: 'm1', text: 'recovered' }]),
        cursor: { afterSeq: 2 },
      }),
    };

    const restore = new ConversationRestoreService({
      order: createSyncOrder(),
      conversations: h.conversations,
      projects: h.projectStore,
      deletions,
      localSessions: h.localSessions,
      checkpoints,
      clock: { now: () => now },
      getClients: () => ({
        threads: threadsClient,
        runLog: runLogClient,
        scope: activeScope,
        scopeKey: activeScopeKey,
      }),
      isSessionLive: () => false,
    });

    // First pullChanged has no checkpoint -> full listing
    await restore.pullChanged();
    expect(seenFilters[0]).toBeUndefined();
    expect(checkpoints.get('user-1::prod')).toBeNull();

    // Next pullChanged uses since - CHANGE_OVERLAP_MS and retries t-flaky by id
    now += 30_000;
    await restore.pullChanged();
    expect(seenFilters[1]).toEqual({
      changedSince: new Date(1_700_000_000_000 - CHANGE_OVERLAP_MS).toISOString(),
    });
    expect(seenFilters[2]).toEqual({ ids: ['t-flaky'] });

    // Switching scope resets checkpoint and triggers a fresh full listing
    activeScope = scopeB;
    activeScopeKey = 'user-2::prod';
    h.setScope(scopeB);
    await restore.pullChanged();
    expect(seenFilters.at(-1)).toBeUndefined();
    expect(checkpoints.get('user-1::prod')).toBeNull();
  });

  it('resumes a shared checkpoint without missing previously failed or live-deferred threads', async () => {
    const h = makeHarness();
    const scopeKey = 'user-1::prod';
    const checkpoints = new MemoryCheckpointStore();
    const safe = Date.parse('2026-01-01T00:00:00.000Z');
    const changedAt = new Date(safe + 1_000).toISOString();
    let now = safe + CHANGE_OVERLAP_MS + 60_000;
    checkpoints.set(scopeKey, safe);
    const threads: RemoteThread[] = ['failed', 'deferred'].map((id) => ({
      id,
      title: id,
      ownerId: scopeA.userId,
      createdAt: changedAt,
      updatedAt: changedAt,
    }));
    h.chats.set('deferred', {
      id: 'deferred',
      title: 'deferred',
      remoteId: 'deferred',
      scope: scopeA,
    });
    const listThreads = jest.fn<ReturnType<ThreadSyncClient['listThreads']>, Parameters<ThreadSyncClient['listThreads']>>(
      async (filter) => threads.filter((thread) =>
        !filter ||
        filter.ids?.includes(thread.id) ||
        (filter.changedSince !== undefined && thread.updatedAt >= filter.changedSince)
      )
    );
    let fail = true;
    let live = true;
    const listRuns = jest.fn(async (threadId: string): Promise<RemoteRun[]> => {
      if (fail && threadId === 'failed') throw new Error('transient read error');
      return [{ id: `run-${threadId}`, threadId, status: 'idle', updatedAt: changedAt }];
    });
    const makeRestore = () => new ConversationRestoreService({
      order: createSyncOrder(),
      conversations: h.conversations,
      projects: h.projectStore,
      localSessions: h.localSessions,
      deletions: new ThreadDeletions({
        store: new MemoryThreadDeletionStore(),
        getDrainContext: () => null,
      }),
      checkpoints,
      clock: { now: () => now },
      getClients: () => ({
        threads: { listThreads },
        runLog: {
          listRuns,
          listChangedRuns: async () => [],
          read: async (runId) => ({
            records: makeRunRecords(runId, [{ id: 'm1', text: 'recovered' }]),
            cursor: { afterSeq: 2 },
          }),
        },
        scope: scopeA,
        scopeKey,
      }),
      isSessionLive: (id) => id === 'deferred' && live,
    });

    const first = makeRestore();
    expect(await first.pullChanged()).toEqual([]);
    for (let i = 0; i < MAX_RESTORE_ATTEMPTS; i++) {
      now += 10_000;
      expect(await first.pullChanged()).toEqual([]);
    }
    expect(listThreads).toHaveBeenLastCalledWith({ ids: ['deferred'] });
    expect(listRuns.mock.calls.filter(([id]) => id === 'failed')).toHaveLength(MAX_RESTORE_ATTEMPTS);
    expect(checkpoints.get(scopeKey)).toBe(safe);

    fail = false;
    live = false;
    listThreads.mockClear();
    expect(await makeRestore().pullChanged()).toEqual(['failed', 'deferred']);
    expect(listThreads).toHaveBeenCalledTimes(1);
    expect(listThreads).toHaveBeenCalledWith({
      changedSince: new Date(safe - CHANGE_OVERLAP_MS).toISOString(),
    });
    expect(checkpoints.get(scopeKey)).toBe(now);
  });

  it('sorts newest-first runs chronologically, retains live-deferred threads for poll, and preserves unsynced local messages on cloud runs', async () => {
    const h = makeHarness();
    const deletions = new ThreadDeletions({
      store: new MemoryThreadDeletionStore(),
      getDrainContext: () => null,
    });

    // Local conversation with an unsynced message whose latest remote run is cloud
    const localWithUnsynced = [
      JSON.stringify({
        type: 'session',
        version: 3,
        id: 't-cloud-local',
        timestamp: '2026-01-01T00:00:00.000Z',
      }),
      JSON.stringify({
        type: 'message',
        id: 'local-only-msg',
        parentId: null,
        timestamp: '2026-01-01T00:00:02.000Z',
        message: { role: 'user', content: 'unsynced local message' },
      }),
    ].join('\n');
    h.chats.set('t-cloud-local', {
      id: 't-cloud-local',
      remoteId: 't-cloud-local',
      title: 'Local draft',
      ownerId: scopeA.userId,
      sessionKey: 'session://t-cloud-local',
    });
    h.sessionFiles.set('session://t-cloud-local', localWithUnsynced);

    let live = true;
    h.chats.set('t-open', {
      id: 't-open',
      remoteId: 't-open',
      title: 'Open chat',
      ownerId: scopeA.userId,
    });

    const threads: RemoteThread[] = [
      {
        id: 't-cloud-local',
        title: 'Local draft',
        ownerId: scopeA.userId,
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 't-open',
        title: 'Open chat',
        ownerId: scopeA.userId,
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    // Return runs newest-first (like GraphQL CREATED_AT_DESC)
    const runsByThread: Record<string, RemoteRun[]> = {
      't-cloud-local': [
        {
          id: 'r-cloud-new',
          threadId: 't-cloud-local',
          status: 'idle',
          placement: 'cloud',
          createdAt: '2026-01-01T00:00:10.000Z',
          updatedAt: '2026-01-01T00:00:10.000Z',
        },
        {
          id: 'r-local-old',
          threadId: 't-cloud-local',
          status: 'idle',
          placement: 'local',
          createdAt: '2026-01-01T00:00:01.000Z',
          updatedAt: '2026-01-01T00:00:01.000Z',
        },
      ],
      't-open': [
        {
          id: 'r-open-2',
          threadId: 't-open',
          status: 'idle',
          placement: 'local',
          createdAt: '2026-01-01T00:00:20.000Z',
          updatedAt: '2026-01-01T00:00:20.000Z',
        },
        {
          id: 'r-open-1',
          threadId: 't-open',
          status: 'idle',
          placement: 'local',
          createdAt: '2026-01-01T00:00:05.000Z',
          updatedAt: '2026-01-01T00:00:05.000Z',
        },
      ],
    };

    const recordsByRun: Record<string, RunEventRecord[]> = {
      'r-local-old': makeRunRecords('r-local-old', [{ id: 'm-old', text: 'first' }]),
      'r-cloud-new': makeRunRecords('r-cloud-new', [{ id: 'm-cloud', text: 'second' }]),
      'r-open-1': makeRunRecords('r-open-1', [{ id: 'm-a', text: 'older' }]),
      'r-open-2': makeRunRecords('r-open-2', [{ id: 'm-b', text: 'newer' }]),
    };

    const restore = new ConversationRestoreService({
      order: createSyncOrder(),
      conversations: h.conversations,
      projects: h.projectStore,
      deletions,
      localSessions: h.localSessions,
      getClients: () => ({
        threads: {
          listThreads: async (filter) => {
            if (!filter) return threads;
            if (filter.ids) return threads.filter((t) => filter.ids!.includes(t.id));
            return [];
          },
        },
        runLog: {
          listRuns: async (tid) => runsByThread[tid] ?? [],
          listChangedRuns: async () => [],
          read: async (rid) => ({ records: recordsByRun[rid] ?? [], cursor: { afterSeq: 0 } }),
        },
        scope: scopeA,
        scopeKey: 'user-1::prod',
      }),
      isSessionLive: (id) => id === 't-open' && live,
    });

    // First pull: t-cloud-local keeps its unsynced local session (not overwritten to cloud),
    // and t-open is skipped because it is live (but retained in liveDeferred).
    expect(await restore.pullChanged()).toEqual([]);
    expect(h.chats.get('t-cloud-local')?.placement).toBeUndefined();
    expect(h.sessionFiles.get('session://t-cloud-local')).toContain('unsynced local message');

    // Once t-open closes, the next incremental pullChanged re-fetches t-open and restores
    // runs in chronological order (older before newer).
    live = false;
    expect(await restore.pullChanged()).toEqual(['t-open']);
    const restoredText = h.sessionFiles.get('session://t-open') ?? '';
    expect(restoredText.indexOf('older')).toBeGreaterThan(-1);
    expect(restoredText.indexOf('older')).toBeLessThan(restoredText.indexOf('newer'));
  });
});
