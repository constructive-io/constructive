import {
  afterHold,
  afterHoldCleared,
  afterKeep,
  afterMove,
  afterRename,
  afterRestore,
  afterSync,
  afterUnlink,
  canKeepHeld,
  conversationLink,
  type ConversationRecord,
  heldOn,
  isThreadGone,
  machineTags,
  nextSyncStep,
  parseThreadTags,
  projectTags,
  pushLands,
  readThreadIdentity,
  restoreTarget,
  safeDirName,
  takesListedTitle,
  threadMeta,
  withLink,
  withRun,
} from '../src';

describe('conversation-link state machine', () => {
  it('transitions local -> linked -> rename -> move -> sync -> hold -> keep', () => {
    let link = conversationLink({});
    expect(link).toEqual({ kind: 'local', dirty: false, titlePending: false });

    link = afterRename(link);
    expect(link).toEqual({ kind: 'local', dirty: true, titlePending: true });

    link = afterSync(link, 'thread-1', 1000, false);
    expect(link).toEqual({
      kind: 'linked',
      threadId: 'thread-1',
      syncedAt: 1000,
      dirty: false,
      titlePending: false,
    });

    link = afterMove(link);
    expect(link.dirty).toBe(true);
    expect(link.titlePending).toBe(false);

    const held = afterHold(link);
    expect(held).toMatchObject({ kind: 'held', threadId: 'thread-1', dirty: true });
    expect(heldOn(held!, 'thread-1')).toBe(true);
    expect(heldOn(held!, 'thread-2')).toBe(false);

    // Reviving clears hold and marks dirty
    const revived = afterHoldCleared(held!, 'thread-1');
    expect(revived).toMatchObject({ kind: 'linked', threadId: 'thread-1', dirty: true });

    // Keep retires old thread and transitions back to local + dirty
    const kept = afterKeep(held!, 'thread-1');
    expect(kept).toEqual({ kind: 'local', dirty: true, titlePending: false });
  });

  it('guards pushLands against stale pushes', () => {
    expect(pushLands({}, { threadId: undefined })).toBe(true);
    expect(pushLands({ remoteId: 't-1' }, { threadId: undefined })).toBe(false);
    expect(pushLands({ remoteId: 't-1' }, { threadId: 't-1' })).toBe(true);
    expect(pushLands({ remoteId: 't-2' }, { threadId: 't-1' })).toBe(false);
    expect(pushLands({ remoteId: 't-1', syncHold: 'thread-gone' }, { threadId: 't-1' })).toBe(
      true
    );
  });

  it('round-trips LinkFields through withLink and handles runs and restore', () => {
    const base: ConversationRecord = { id: 'c1', title: 'Hello' };
    const linked = withLink(
      base,
      afterSync(conversationLink(base), 'thread-1', 1234, false)
    );
    expect(linked.remoteId).toBe('thread-1');
    expect(linked.syncedAt).toBe(1234);
    expect(linked.dirty).toBeUndefined();
    expect(linked.syncHold).toBeUndefined();

    const withRunLink = withRun(conversationLink(linked), 'run-1', 'thread-1');
    expect(withRunLink).toMatchObject({ kind: 'linked', threadId: 'thread-1', runId: 'run-1' });
    expect(withRun(conversationLink(linked), 'run-1', 'other-thread')).toBeUndefined();

    const restored = afterRestore(conversationLink(linked), {
      remoteId: 'thread-1',
      syncedAt: 5000,
      runId: 'run-2',
    });
    expect(restored).toEqual({
      kind: 'linked',
      threadId: 'thread-1',
      syncedAt: 5000,
      runId: 'run-2',
      dirty: false,
      titlePending: false,
    });

    expect(afterUnlink(conversationLink(linked), 'thread-1')).toEqual({
      kind: 'local',
      dirty: false,
      titlePending: false,
    });
    expect(afterUnlink(conversationLink(linked), 'wrong')).toBeUndefined();
  });

  it('checks takesListedTitle, canKeepHeld, isThreadGone, and nextSyncStep', () => {
    const clean = conversationLink({ remoteId: 't-1', syncedAt: 10 });
    expect(takesListedTitle(clean, 't-1')).toBe(true);
    expect(takesListedTitle(clean, 't-2')).toBe(false);
    expect(takesListedTitle(afterRename(clean), 't-1')).toBe(false);

    expect(canKeepHeld({ syncHold: 'thread-gone', placement: 'local' })).toBe(true);
    expect(canKeepHeld({ syncHold: 'thread-gone', placement: 'cloud' })).toBe(false);
    expect(canKeepHeld({ placement: 'local' })).toBe(false);

    expect(isThreadGone(new Error('Parent not found: thread-abc'), 'thread-abc')).toBe(true);
    expect(isThreadGone(new Error('network timeout'), 'thread-abc')).toBe(false);
    expect(isThreadGone(new Error('Parent not found: other-id'), 'thread-abc')).toBe(false);

    const s1 = nextSyncStep();
    const s2 = nextSyncStep();
    expect(s2).toBeGreaterThan(s1);
  });
});

describe('thread-tags and restore-target', () => {
  it('encodes and parses project/machine tags preferring columns over tags', () => {
    const tags = [
      ...projectTags({ id: '11111111-1111-1111-1111-111111111111', name: 'App', databaseId: 'db1' }),
      ...machineTags({ machineId: 'm-tag', agentMode: 'embedded' }),
    ];
    expect(parseThreadTags(tags)).toEqual({
      projectId: '11111111-1111-1111-1111-111111111111',
      projectName: 'App',
      databaseId: 'db1',
      machineId: 'm-tag',
      agentMode: 'embedded',
    });

    // Columns win over tags for machineId + agentMode together
    expect(
      threadMeta({ tags, machineId: 'm-col', agentMode: 'daemon' })
    ).toMatchObject({
      projectId: '11111111-1111-1111-1111-111111111111',
      machineId: 'm-col',
      agentMode: 'daemon',
    });
  });

  it('validates thread identity and resolves restore targets safely', () => {
    const validUuid = '11111111-1111-1111-1111-111111111111';
    expect(
      readThreadIdentity({ id: '../bad', tags: [] }, () => false)
    ).toEqual({ ok: false, reason: 'thread-id' });
    expect(
      readThreadIdentity({ id: 't1', tags: ['project:../escape'] }, () => false)
    ).toEqual({ ok: false, reason: 'project-id' });
    expect(
      readThreadIdentity({ id: 't1', tags: ['db:bad/id'] }, () => false)
    ).toEqual({ ok: false, reason: 'database-id' });

    const ok = readThreadIdentity(
      { id: 't1', tags: [`project:${validUuid}`, 'name:My Project!'] },
      () => false
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;

    const emptyProjects = {
      get: (): undefined => undefined,
      list: (): never[] => [],
      hasStoredProject: () => false,
    };
    expect(restoreTarget(ok.identity, emptyProjects)).toEqual({
      kind: 'create',
      projectId: validUuid,
      name: 'My Project!',
      dirName: 'My-Project',
    });

    // Hidden project (stored for another workspace) is skipped
    expect(
      restoreTarget(ok.identity, {
        ...emptyProjects,
        hasStoredProject: (id) => id === validUuid,
      })
    ).toEqual({ kind: 'skip', reason: 'hidden-project' });

    expect(safeDirName('..')).toBe('restored-project');
    expect(safeDirName('.')).toBe('restored-project');
    expect(safeDirName('   ')).toBe('restored-project');
  });
});
