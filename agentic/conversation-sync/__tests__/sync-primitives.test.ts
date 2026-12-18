import {
  classifySyncError,
  coalesceRuns,
  isDuplicateKeyError,
  isPermanentRejectionError,
  KeyedQueue,
  moreActionable,
  type PollWindow,
  SYNC_IDLE,
  SyncLane,
  SyncPoll,
  SyncRetry,
  type SyncStatusEvent,
  trackWindowVisibility,
} from '../src';

describe('coalesceRuns & KeyedQueue', () => {
  it('coalesces concurrent calls into at most one running and one queued', async () => {
    let calls = 0;
    let release!: () => void;
    const run = coalesceRuns(async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    });

    const p1 = run();
    const p2 = run();
    const p3 = run();
    expect(p2).toBe(p3);
    release();
    await Promise.all([p1, p2, p3]);
    expect(calls).toBe(2);
  });

  it('serializes work per key without blocking other keys and survives errors', async () => {
    const queue = new KeyedQueue();
    const order: string[] = [];

    const p1 = queue.run('a', async () => {
      order.push('a1-start');
      await new Promise((r) => setTimeout(r, 10));
      order.push('a1-end');
    });
    const p2 = queue.run('a', async () => {
      order.push('a2-fail');
      throw new Error('boom');
    });
    const p3 = queue.run('a', async () => {
      order.push('a3');
    });
    const pb = queue.run('b', async () => {
      order.push('b1');
    });

    await Promise.all([p1, p2, p3, pb]);
    expect(order.indexOf('a1-end')).toBeLessThan(order.indexOf('a2-fail'));
    expect(order.indexOf('a2-fail')).toBeLessThan(order.indexOf('a3'));
    await queue.idle('a');
  });
});

describe('sync-status classification', () => {
  it('falls back when the structured kind is a prototype key', () => {
    expect(classifySyncError({ kind: 'toString', message: 'fixture' })).toEqual({
      kind: 'error',
      message: 'fixture',
    });
  });

  it('ranks status severity and classifies common errors', () => {
    expect(moreActionable(SYNC_IDLE, { kind: 'offline' })).toEqual({ kind: 'offline' });
    expect(
      moreActionable({ kind: 'error', message: 'x' }, { kind: 'session-expired' })
    ).toEqual({ kind: 'session-expired' });
    expect(
      moreActionable({ kind: 'session-expired' }, { kind: 'offline' })
    ).toEqual({ kind: 'session-expired' });

    expect(classifySyncError(Object.assign(new Error('Unauthorized'), { status: 401 }))).toEqual({
      kind: 'session-expired',
    });
    expect(classifySyncError(new Error('fetch failed: ECONNREFUSED'))).toEqual({
      kind: 'offline',
    });
    expect(classifySyncError(new Error('boom'))).toEqual({ kind: 'error', message: 'boom' });

    expect(isDuplicateKeyError(new Error('duplicate key value violates unique constraint'))).toBe(
      true
    );
    expect(isPermanentRejectionError(Object.assign(new Error('Too large'), { status: 413 }))).toBe(
      true
    );
    expect(isPermanentRejectionError(Object.assign(new Error('Server err'), { status: 500 }))).toBe(
      false
    );
  });
});

describe('SyncLane', () => {
  it('always drains deletions before pulling and isolates exclusive jobs', async () => {
    const steps: string[] = [];
    const statuses: SyncStatusEvent[] = [];
    const lane = new SyncLane({
      drainDeletions: async () => {
        steps.push('drain');
        return SYNC_IDLE;
      },
      pushPending: async (prior) => {
        steps.push(`push:${prior.kind}`);
      },
      flushRunLog: async () => {
        steps.push('flush');
      },
      pullThreads: async () => {
        steps.push('pull');
      },
      pullChanged: async () => {
        steps.push('poll');
      },
      onStatus: (e) => statuses.push(e),
    });

    await Promise.all([
      lane.full(),
      lane.exclusive(async () => {
        steps.push('exclusive');
        return 42;
      }),
      lane.poll(),
    ]);

    expect(steps).toEqual(['drain', 'push:idle', 'flush', 'pull', 'exclusive', 'drain', 'poll']);
    expect(statuses).toEqual([]);
  });
});

describe('SyncPoll & SyncRetry', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('polls on visibility, backs off on error, pauses on session-expired, and resumes', async () => {
    let listener!: (event: SyncStatusEvent) => void;
    let pulls = 0;
    let signedIn = true;
    const poll = new SyncPoll({
      pull: async () => {
        pulls += 1;
        if (pulls === 1) listener({ kind: 'offline' });
        else if (pulls === 2) listener({ kind: 'session-expired' });
        else listener(SYNC_IDLE);
      },
      isSignedIn: () => signedIn,
      onStatus: (fn) => {
        listener = fn;
        return () => {};
      },
      baseIntervalMs: 1000,
      maxIntervalMs: 4000,
    });

    poll.setVisible(true);
    await Promise.resolve();
    expect(pulls).toBe(1);

    // Backed off to 2000ms after first failure
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(pulls).toBe(1);

    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(pulls).toBe(2);

    // Session-expired pauses timers completely
    jest.advanceTimersByTime(10_000);
    await Promise.resolve();
    expect(pulls).toBe(2);

    // Resume pulls immediately and resets backoff
    poll.resume();
    await Promise.resolve();
    expect(pulls).toBe(3);

    signedIn = false;
    poll.dispose();
  });

  it('tracks window visibility and forwards focus to SyncPoll', () => {
    const events: string[] = [];
    const handlers = new Map<string, () => void>();
    let visible = true;
    const win: PollWindow = {
      isDestroyed: () => false,
      isVisible: () => visible,
      isMinimized: () => false,
      on: (event, fn) => {
        handlers.set(event, fn);
      },
    };
    let onFocus!: () => void;
    trackWindowVisibility(
      {
        setVisible: (v) => events.push(`visible:${v}`),
        focus: () => events.push('focus'),
      },
      {
        all: () => [win],
        onCreated: () => {},
        onFocus: (fn) => {
          onFocus = fn;
        },
        onBlur: () => {},
      }
    );
    expect(events).toEqual(['visible:true']);
    visible = false;
    handlers.get('hide')?.();
    expect(events).toEqual(['visible:true', 'visible:false']);
    visible = true;
    onFocus();
    expect(events).toEqual(['visible:true', 'visible:false', 'visible:true', 'focus']);
  });

  it('schedules a single retry on error/offline and cancels on idle/session-expired', async () => {
    let runs = 0;
    const retry = new SyncRetry(async () => {
      runs += 1;
    }, 500);

    retry.note({ kind: 'offline' });
    retry.note({ kind: 'error', message: 'again' });
    jest.advanceTimersByTime(500);
    await Promise.resolve();
    expect(runs).toBe(1);

    retry.note({ kind: 'error', message: 'fail' });
    retry.note({ kind: 'idle' });
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(runs).toBe(1);
  });
});
