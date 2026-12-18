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
  MemoryThreadDeletionStore,
  type ProjectRecord,
  pushLands,
  type PushStart,
  SYNC_IDLE,
  type SyncScope,
  type SyncStatusEvent,
  ThreadDeletions,
  type ThreadSyncClient,
  withLink,
} from '../src';

const scope: SyncScope = { userId: 'user-1', network: 'prod' };

function makeInMemoryConversationStore(initial: ConversationRecord[] = []) {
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
      holdStep.set(id, Number.MAX_SAFE_INTEGER);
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
