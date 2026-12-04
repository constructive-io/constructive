// pg-cache closes every pool on SIGTERM unless the process takes over its own
// shutdown. These tests load lru.ts in isolation so the SIGTERM listener they
// inspect is the one this load registered, not one from another test module.

import type pg from 'pg';

type Lru = typeof import('../lru');

const createMockPool = (): pg.Pool => {
  let ended = false;
  return {
    get ended() { return ended; },
    end: jest.fn(async () => { ended = true; })
  } as unknown as pg.Pool;
};

const loadLru = (): { lru: Lru; listener: () => void } => {
  const on = jest.spyOn(process, 'on');
  let lru!: Lru;
  jest.isolateModules(() => {
    lru = jest.requireActual<Lru>('../lru');
  });
  const calls = on.mock.calls.filter(([event]) => event === 'SIGTERM');
  on.mockRestore();
  expect(calls).toHaveLength(1);
  return { lru, listener: calls[0][1] as () => void };
};

describe('pg-cache SIGTERM handling', () => {
  const loaded: Lru[] = [];

  afterEach(async () => {
    for (const lru of loaded.splice(0)) {
      lru.disableCloseOnSignal();
      await lru.close();
    }
  });

  it('closes every pool on SIGTERM by default', async () => {
    const { lru, listener } = loadLru();
    loaded.push(lru);
    const pool = createMockPool();
    lru.pgCache.set('signal_default', pool);

    expect(process.listeners('SIGTERM')).toContain(listener);
    listener();
    await lru.pgCache.waitForDisposals();

    expect(pool.end).toHaveBeenCalledTimes(1);
  });

  it('stops listening for SIGTERM once disabled, and stays disabled', () => {
    const { lru, listener } = loadLru();
    loaded.push(lru);
    const pool = createMockPool();
    lru.pgCache.set('signal_disabled', pool);

    lru.disableCloseOnSignal();
    lru.disableCloseOnSignal();

    expect(process.listeners('SIGTERM')).not.toContain(listener);
    expect(lru.pgCache.get('signal_disabled')).toBe(pool);
    expect(pool.end).not.toHaveBeenCalled();
  });
});
