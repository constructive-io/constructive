import {
  afterHold,
  afterHoldCleared,
  afterKeep,
  afterSync,
  type ApplySyncStateInput,
  conversationLink,
  type ConversationRecord,
  type ConversationStorePort,
  ConversationSyncService,
  createConversationSync,
  type CreateConversationSyncOptions,
  createSyncOrder,
  MemoryThreadDeletionStore,
  type ProjectRecord,
  pushLands,
  type PushStart,
  type RemoteRun,
  type RemoteThread,
  RunLogPaused,
  type RunLogSyncClient,
  SYNC_IDLE,
  type SyncScope,
  type SyncStatusEvent,
  type SyncOrder,
  ThreadDeletions,
  type ThreadSyncClient,
  withLink,
} from '../src';

const scope: SyncScope = { userId: 'user-1', network: 'prod' };

function makeInMemoryConversationStore(initial: ConversationRecord[] = [], order?: SyncOrder) {
  const map = new Map<string, ConversationRecord>(initial.map((c) => [c.id, { ...c }]));
  const holdStep = new Map<string, number>();

  const store: ConversationStorePort & {
    put(chat: ConversationRecord): void;
  } = {
    put(chat) {
      map.set(chat.id, { ...chat });
    },
    get(id) {
      return map.get(id);
    },
    all() {
      return [...map.values()];
    },
    setDirty(id, dirty) {
      const chat = map.get(id);
      if (chat) map.set(id, { ...chat, dirty });
    },
    applySyncState(id, input: ApplySyncStateInput) {
      const chat = map.get(id);
      if (!chat || !pushLands(chat, input.startedFrom)) return false;
      const titleStillPending =
        conversationLink(chat).titlePending && input.sentTitle !== chat.title;
      const next = withLink(
        chat,
        afterSync(conversationLink(chat), input.remoteId, input.syncedAt, titleStillPending)
      );
      map.set(id, { ...next, ownerId: input.ownerId });
      return true;
    },
    holdSync(id, startedFrom: PushStart) {
      const chat = map.get(id);
      if (!chat || !pushLands(chat, startedFrom)) return false;
      const held = afterHold(conversationLink(chat));
      if (!held) return false;
      map.set(id, withLink(chat, held));
      holdStep.set(id, order?.next() ?? Number.MAX_SAFE_INTEGER);
      return true;
    },
    clearSyncHold(id, threadId, listedAt) {
      const chat = map.get(id);
      if (!chat) return false;
      const heldAt = holdStep.get(id);
      if (heldAt !== undefined && listedAt < heldAt && heldAt !== Number.MAX_SAFE_INTEGER) {
        return false;
      }
      const next = afterHoldCleared(conversationLink(chat), threadId);
      if (!next) return false;
      map.set(id, withLink(chat, next));
      holdStep.delete(id);
      return true;
    },
    async keepHeld(id, threadId, retire) {
      const chat = map.get(id);
      if (!chat) return false;
      const next = afterKeep(conversationLink(chat), threadId);
      if (!next) return false;
      if (threadId) await retire([threadId]);
      map.set(id, withLink(chat, next));
      holdStep.delete(id);
      return true;
    },
  };
  return store;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function facadeHarness(order?: SyncOrder) {
  const chat = { id: 'chat', title: 'My chat', scope, remoteId: 'thread', ownerId: scope.userId };
  const thread = {
    id: chat.remoteId,
    title: chat.title,
    ownerId: scope.userId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const run: RemoteRun = {
    id: 'run',
    threadId: thread.id,
    status: 'pending',
    updatedAt: thread.updatedAt,
  };
  const store = makeInMemoryConversationStore([chat], order);
  const conversations: CreateConversationSyncOptions['conversations'] = {
    ...store,
    clearSyncHold: jest.fn(store.clearSyncHold),
    adoptRemoteTitle: jest.fn(() => false),
    upsertRestored: jest.fn(),
    setRunLog: (id, runId) => {
      const chat = store.get(id);
      if (!chat) return undefined;
      const next = { ...chat, runId: runId ?? undefined };
      store.put(next);
      return next;
    },
  };
  const threads = {
    createThread: jest.fn(async () => thread),
    updateThread: jest.fn(async () => true),
    getThread: jest.fn(async () => thread),
    listThreads: jest.fn(async (): Promise<RemoteThread[]> => [thread]),
    deleteThread: jest.fn(async () => true),
  };
  const runs = {
    listRuns: async () => [],
    listChangedRuns: async () => [],
    read: async () => ({ records: [], cursor: { afterSeq: 0 } }),
    getRun: async () => null,
    createRun: jest.fn(async () => run),
    updateRun: jest.fn(async () => {}),
    appendEvent: jest.fn(async () => {}),
  } satisfies RunLogSyncClient;
  const onStatus = jest.fn();
  const handle = createConversationSync({
    order: order ?? createSyncOrder(),
    conversations,
    projects: {
      currentScope: () => scope,
      get: () => undefined,
      hasStoredProject: () => false,
      list: () => [],
      createRestoredProject: async () => undefined,
    },
    localSessions: { read: () => '', write: () => 'session' },
    getTarget: () => ({ scope, endpointKey: 'https://api.test', threads, runs }),
    onStatus,
    retryDelayMs: 20,
  });
  return { handle, chat, thread, run, conversations, threads, runs, onStatus };
}

describe('createConversationSync lifecycle', () => {
  it('does not rearm retry for late failures after cancel, but can retry later work', async () => {
    jest.useFakeTimers();
    try {
      const { handle, threads, onStatus } = facadeHarness();
      const listing = deferred<RemoteThread[]>();
      threads.listThreads.mockReturnValueOnce(listing.promise);
      const pull = handle.restore.pull();
      await handle.cancel();
      listing.reject(new Error('fetch failed'));
      await pull;
      expect(onStatus).toHaveBeenLastCalledWith({ kind: 'offline' });
      expect(jest.getTimerCount()).toBe(0);

      threads.listThreads.mockRejectedValueOnce(new Error('fetch failed'));
      await handle.restore.pull();
      expect(jest.getTimerCount()).toBe(1);
      await handle.close();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes once, drops late status and queued pulls, and gates exposed services', async () => {
    jest.useFakeTimers();
    try {
      const { handle, threads, chat, onStatus } = facadeHarness();
      const listing = deferred<RemoteThread[]>();
      const started = deferred<void>();
      threads.listThreads.mockImplementationOnce(() => {
        started.resolve();
        return listing.promise;
      });
      const onStatusListener = jest.fn();
      handle.onStatus(onStatusListener);
      const first = handle.pull();
      const queued = handle.pull();
      await started.promise;

      const closing = handle.close();
      expect(handle.close()).toBe(closing);
      expect(await handle.sync.syncConversation(chat.id)).toEqual(SYNC_IDLE);
      expect(await handle.sync.ensureThread(chat.id)).toBeNull();
      expect(await handle.syncAgain(chat.id, chat.remoteId)).toEqual({ kind: 'unchanged' });
      expect(await handle.restore.pullChanged()).toEqual([]);
      expect(await handle.runLogWriter.open(chat.id)).toBeNull();
      await expect(handle.lane.exclusive(async () => {})).rejects.toThrow('sync lane is closed');
      handle.poll.focus();
      handle.poll.resume();
      handle.retry.note({ kind: 'offline' });

      listing.reject(new Error('fetch failed'));
      await Promise.all([first, queued, closing]);
      expect(onStatus).not.toHaveBeenCalled();
      expect(onStatusListener).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
      expect(threads.listThreads).toHaveBeenCalledTimes(1);
      expect(threads.updateThread).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('waits for an opening run to finish, then parks it and pauses its store', async () => {
    const { handle, chat, run, runs } = facadeHarness();
    const creatingRun = deferred<RemoteRun>();
    const started = deferred<void>();
    runs.createRun.mockImplementationOnce(() => {
      started.resolve();
      return creatingRun.promise;
    });
    const opening = handle.runLogWriter.open(chat.id);
    await started.promise;
    const closing = handle.close();
    expect(runs.updateRun).not.toHaveBeenCalled();
    creatingRun.resolve(run);
    const opened = await opening;
    await closing;
    expect(runs.updateRun).toHaveBeenCalledTimes(1);
    expect(runs.updateRun).toHaveBeenCalledWith(run.id, { status: 'idle' });
    expect(opened).not.toBeNull();
    await expect(opened!.store.append(run.id, [])).rejects.toBeInstanceOf(RunLogPaused);
  });

  it('writes run-log appends admitted before close without an attached replay lane', async () => {
    const { handle, chat, run, runs } = facadeHarness();
    const opened = await handle.runLogWriter.open(chat.id);
    const admitted = opened!.store.append(run.id, [{
      type: 'session',
      version: 3,
      id: run.id,
      timestamp: run.updatedAt,
      cwd: '/tmp',
    }]);
    expect(runs.appendEvent).not.toHaveBeenCalled();

    const closing = handle.close();
    await expect(opened!.store.append(run.id, [])).rejects.toBeInstanceOf(RunLogPaused);
    await expect(admitted).resolves.toHaveLength(1);
    await closing;
    expect(runs.appendEvent).toHaveBeenCalledTimes(1);
    expect(runs.appendEvent).toHaveBeenCalledWith(expect.objectContaining({ runId: run.id, seq: 1 }));
    expect(runs.appendEvent.mock.invocationCallOrder[0]).toBeLessThan(
      runs.updateRun.mock.invocationCallOrder.at(-1)!
    );
    expect(runs.updateRun).toHaveBeenLastCalledWith(run.id, { status: 'idle' });
  });

  it('shares a scoped order across a host hold, an older listing, and a newer Keep lookup', async () => {
    const order = createSyncOrder();
    const { handle, chat, thread, threads, conversations } = facadeHarness(order);
    const listing = deferred<RemoteThread[]>();
    threads.listThreads.mockReturnValueOnce(listing.promise);
    const pulling = handle.restore.pull();
    await Promise.resolve();
    expect(threads.listThreads).toHaveBeenCalledTimes(1);
    expect(conversations.holdSync(chat.id, { threadId: thread.id })).toBe(true);
    listing.resolve([thread]);
    await pulling;
    expect(conversations.clearSyncHold).toHaveBeenLastCalledWith(chat.id, thread.id, 1);
    expect(conversations.get(chat.id)?.syncHold).toBe('thread-gone');

    expect(await handle.syncAgain(chat.id, thread.id)).toEqual({ kind: 'revived' });
    expect(conversations.clearSyncHold).toHaveBeenLastCalledWith(chat.id, thread.id, 3);
    expect(conversations.get(chat.id)?.syncHold).toBeUndefined();
    expect(createSyncOrder().next()).toBe(1);
    await handle.close();
  });
});

describe('ConversationSyncService', () => {
  it('coalesces concurrent ensureThread calls and falls back on duplicate-key UUID reuse', async () => {
    const uuid = '11111111-1111-1111-1111-111111111111';
    const conversations = makeInMemoryConversationStore([
      { id: uuid, title: 'First chat', scope },
    ]);
    const deletionStore = new MemoryThreadDeletionStore();
    const deletions = new ThreadDeletions({
      store: deletionStore,
      getDrainContext: () => null,
    });

    let createCalls = 0;
    const client: ThreadSyncClient = {
      createThread: async (input) => {
        createCalls += 1;
        if (input.id) {
          throw new Error('duplicate key value violates unique constraint');
        }
        return { id: '22222222-2222-2222-2222-222222222222' };
      },
      updateThread: async () => true,
      getThread: async () => null,
      listThreads: async () => [],
      deleteThread: async () => true,
    };

    const sync = new ConversationSyncService({
      order: createSyncOrder(),
      conversations,
      projects: { get: () => undefined, hasStoredProject: () => false },
      deletions,
      getAuth: () => ({ client, scope, endpointKey: 'https://api.test' }),
      getHostMachineId: () => 'machine-1',
    });

    const [a, b] = await Promise.all([sync.ensureThread(uuid), sync.ensureThread(uuid)]);
    expect(a).toBe('22222222-2222-2222-2222-222222222222');
    expect(b).toBe('22222222-2222-2222-2222-222222222222');
    // First attempt with UUID hit duplicate-key, second attempt without id succeeded; concurrent call coalesced.
    expect(createCalls).toBe(2);
    expect(conversations.get(uuid)?.remoteId).toBe('22222222-2222-2222-2222-222222222222');
  });

  it('holds a conversation when updateThread reports missing, and supports syncAgain revive vs keep', async () => {
    const conversations = makeInMemoryConversationStore([
      {
        id: 'c-1',
        title: 'My chat',
        scope,
        remoteId: 't-1',
        ownerId: scope.userId,
        syncedAt: 100,
        dirty: true,
        titlePending: true,
      },
    ]);
    const deletionStore = new MemoryThreadDeletionStore();
    const deletions = new ThreadDeletions({
      store: deletionStore,
      getDrainContext: () => null,
    });
    const statuses: SyncStatusEvent[] = [];

    let threadExists = false;
    let nextId = 2;
    const client: ThreadSyncClient = {
      createThread: async () => ({ id: `t-${nextId++}` }),
      updateThread: async () => threadExists,
      getThread: async (id) =>
        threadExists
          ? {
              id,
              title: 'My chat',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            }
          : null,
      listThreads: async () => [],
      deleteThread: async () => true,
    };

    const sync = new ConversationSyncService({
      order: createSyncOrder(),
      conversations,
      projects: { get: () => undefined, hasStoredProject: () => false },
      deletions,
      getAuth: () => ({ client, scope, endpointKey: 'https://api.test' }),
      onStatus: (e) => statuses.push(e),
    });

    // updateThread returns false -> conversation is held
    await sync.syncConversation('c-1');
    expect(conversations.get('c-1')?.syncHold).toBe('thread-gone');

    // Thread still missing -> Keep retires t-1 and creates t-2
    const keepResult = await sync.syncAgain('c-1', 't-1');
    expect(keepResult).toEqual({ kind: 'kept' });
    expect(deletionStore.isRetired('t-1')).toBe(true);
    expect(conversations.get('c-1')?.remoteId).toBe('t-2');
    expect(conversations.get('c-1')?.syncHold).toBeUndefined();

    // Hold again, then make thread reappear -> syncAgain revives t-2
    threadExists = false;
    await sync.syncConversation('c-1');
    expect(conversations.get('c-1')?.syncHold).toBe('thread-gone');

    threadExists = true;
    const reviveResult = await sync.syncAgain('c-1', 't-2');
    expect(reviveResult).toEqual({ kind: 'revived' });
    expect(conversations.get('c-1')?.remoteId).toBe('t-2');
    expect(conversations.get('c-1')?.syncHold).toBeUndefined();
    expect(statuses.at(-1)).toEqual(SYNC_IDLE);
  });

  it('reconciles pending conversations and folds prior deletion drain failure into terminal status', async () => {
    const project: ProjectRecord = { id: 'p-1', name: 'Demo', databaseId: 'db-1' };
    const conversations = makeInMemoryConversationStore([
      { id: 'c-local', title: 'Offline draft', projectId: 'p-1', scope },
      {
        id: 'c-held',
        title: 'Held chat',
        remoteId: 't-gone',
        syncHold: 'thread-gone',
        dirty: true,
        scope,
      },
    ]);
    const deletions = new ThreadDeletions({
      store: new MemoryThreadDeletionStore(),
      getDrainContext: () => null,
    });
    const statuses: SyncStatusEvent[] = [];
    const createdTitles: string[] = [];

    const client: ThreadSyncClient = {
      createThread: async (input) => {
        createdTitles.push(input.title ?? '');
        return { id: 't-new' };
      },
      updateThread: async () => true,
      getThread: async () => null,
      listThreads: async () => [],
      deleteThread: async () => true,
    };

    const sync = new ConversationSyncService({
      order: createSyncOrder(),
      conversations,
      projects: {
        get: (id) => (id === 'p-1' ? project : undefined),
        hasStoredProject: (id) => id === 'p-1',
      },
      deletions,
      getAuth: () => ({ client, scope, endpointKey: 'https://api.test' }),
      onStatus: (e) => statuses.push(e),
    });

    await sync.reconcile({ kind: 'offline' });
    expect(createdTitles).toEqual(['Offline draft']);
    expect(conversations.get('c-local')?.remoteId).toBe('t-new');
    // Prior offline failure is preserved in the settled status
    expect(statuses.at(-1)).toEqual({ kind: 'offline' });
  });
});
