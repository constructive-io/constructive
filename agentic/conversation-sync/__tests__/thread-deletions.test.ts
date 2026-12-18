import {
  MemoryThreadDeletionStore,
  type RemoteThread,
  SYNC_IDLE,
  type SyncScope,
  ThreadDeletions,
} from '../src';

const scopeA: SyncScope = { userId: 'user-1', network: 'prod' };
const scopeB: SyncScope = { userId: 'user-2', network: 'prod' };

describe('ThreadDeletions', () => {
  it('drains thread deletions, retires them, and isolates other workspaces', async () => {
    const store = new MemoryThreadDeletionStore();
    const deleted: string[] = [];
    const deletions = new ThreadDeletions({
      store,
      getDrainContext: () => ({
        scope: scopeA,
        client: {
          deleteThread: async (id) => {
            deleted.push(id);
            return true;
          },
          listThreads: async () => [],
        },
      }),
    });

    await deletions.record([{ kind: 'thread', threadId: 't-1' }], scopeA);
    await deletions.record([{ kind: 'thread', threadId: 't-other' }], scopeB);

    expect(deletions.covers(scopeA, 't-1')).toBe(true);
    expect(deletions.covers(scopeA, 't-other')).toBe(false);

    const status = await deletions.drain();
    expect(status).toEqual(SYNC_IDLE);
    expect(deleted).toEqual(['t-1']);
    expect(store.isRetired('t-1')).toBe(true);
    expect(deletions.covers(scopeA, 't-1')).toBe(true);
    // Other workspace's pending deletion remains untouched
    expect(store.all().map((r) => (r.kind === 'thread' ? r.threadId : r.projectId))).toEqual([
      't-other',
    ]);
  });

  it('sweeps project threads and schedules and stops early on offline', async () => {
    const store = new MemoryThreadDeletionStore();
    const removedSchedules: string[] = [];
    const deletedThreads: string[] = [];
    let failOffline = true;

    const remoteThreads: RemoteThread[] = [
      {
        id: 't-p1',
        title: 'Mine',
        ownerId: 'user-1',
        tags: ['project:proj-1'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 't-other-owner',
        title: 'Not mine',
        ownerId: 'user-99',
        tags: ['project:proj-1'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const deletions = new ThreadDeletions({
      store,
      getDrainContext: () => ({
        scope: scopeA,
        client: {
          deleteThread: async (id) => {
            if (failOffline) throw new Error('fetch failed: ECONNREFUSED');
            deletedThreads.push(id);
            return true;
          },
          listThreads: async () => remoteThreads,
        },
      }),
      removeSchedules: async (projectId, claim) => {
        removedSchedules.push(`${projectId}:${claim.databaseId}`);
      },
    });

    await deletions.record(
      [
        {
          kind: 'project',
          projectId: 'proj-1',
          schedules: { databaseId: 'db-1', state: 'pending' },
        },
      ],
      scopeA
    );

    expect(deletions.covers(scopeA, 't-p1', 'proj-1')).toBe(true);
    expect(deletions.coversProject(scopeA, 'proj-1')).toBe(true);

    // First drain removes schedules then stops when deleteThread is offline
    const first = await deletions.drain();
    expect(first).toEqual({ kind: 'offline' });
    expect(removedSchedules).toEqual(['proj-1:db-1']);
    expect(store.all()).toHaveLength(1);

    // Second drain succeeds and settles the record without re-running schedules
    failOffline = false;
    const second = await deletions.drain();
    expect(second).toEqual(SYNC_IDLE);
    expect(removedSchedules).toEqual(['proj-1:db-1']);
    expect(deletedThreads).toEqual(['t-p1']);
    expect(store.all()).toHaveLength(0);
    expect(store.isRetired('t-p1')).toBe(true);
  });
});
