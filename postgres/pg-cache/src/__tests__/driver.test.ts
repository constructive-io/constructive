// Locks the pool-factory seam: getPgPool must use a registered factory when
// present, and fall back to the default pg.Pool builder otherwise. This is what
// lets an alternate backend (e.g. PGlite) plug in without any change to pgpm /
// pgsql-* — and guarantees the default path is untouched when nothing registers.

import { randomUUID } from 'crypto';
import pg from 'pg';
import { getPgEnvOptions } from 'pg-env';

import {
  defaultPgPoolFactory,
  getActivePgPoolFactory,
  getPgPool,
  hasPgPoolFactory,
  PgPoolFactory,
  registerPgPoolFactory
} from '../index';
import { pgCache } from '../lru';

const createMockPool = (): pg.Pool =>
  ({ query: jest.fn(), connect: jest.fn(), end: jest.fn(async () => {}) } as unknown as pg.Pool);

const freshConfig = () => {
  const database = `seam_${randomUUID()}`;
  return { database, host: 'localhost', port: 5432, user: 'postgres', password: 'x' };
};

describe('pg-cache pool-factory seam', () => {
  afterEach(async () => {
    registerPgPoolFactory(undefined);
    await pgCache.close();
  });

  it('defaults to no registered factory', () => {
    expect(hasPgPoolFactory()).toBe(false);
    expect(getActivePgPoolFactory()).toBeUndefined();
  });

  it('register/reset toggles the active factory', () => {
    const factory: PgPoolFactory = () => createMockPool();
    registerPgPoolFactory(factory);
    expect(hasPgPoolFactory()).toBe(true);
    expect(getActivePgPoolFactory()).toBe(factory);

    registerPgPoolFactory(undefined);
    expect(hasPgPoolFactory()).toBe(false);
  });

  it('getPgPool builds via the registered factory (no real pg connection)', () => {
    const cfg = freshConfig();
    const mock = createMockPool();
    const factory = jest.fn<pg.Pool, [any]>(() => mock);
    registerPgPoolFactory(factory);

    const pool = getPgPool(cfg);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(pool).toBe(mock);

    pgCache.delete(cfg.database);
  });

  it('reuses the pool for identical connection configs without re-invoking the factory', () => {
    const cfg = freshConfig();
    const factory = jest.fn<pg.Pool, [any]>(() => createMockPool());
    registerPgPoolFactory(factory);

    const first = getPgPool(cfg);
    const second = getPgPool({ ...cfg });

    expect(first).toBe(second);
    expect(factory).toHaveBeenCalledTimes(1);

    pgCache.delete(cfg.database);
  });

  it('reuses the pool when omitted settings resolve to the same connection config', () => {
    const { database } = freshConfig();
    const factory = jest.fn(() => createMockPool());
    registerPgPoolFactory(factory);

    const first = getPgPool({ database });
    const second = getPgPool(getPgEnvOptions({ database }));

    expect(first).toBe(second);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['host', { host: 'another-host' }],
    ['port', { port: 5433 }],
    ['user', { user: 'another-user' }],
    ['password', { password: 'rotated-password' }]
  ] as const)('uses distinct pools for the same database with a different %s', (_field, overrides) => {
    const cfg = freshConfig();
    const factory = jest.fn(() => createMockPool());
    registerPgPoolFactory(factory);

    const first = getPgPool(cfg);
    const second = getPgPool({ ...cfg, ...overrides });

    expect(first).not.toBe(second);
    expect(getPgPool(cfg)).toBe(first);
    expect(getPgPool({ ...cfg, ...overrides })).toBe(second);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('ends all pools for a deleted database without ending pools for another database', async () => {
    const cfg = freshConfig();
    const callback = jest.fn();
    const unregister = pgCache.registerCleanupCallback(callback);
    registerPgPoolFactory(createMockPool);

    try {
      const first = getPgPool(cfg);
      const second = getPgPool({ ...cfg, host: 'another-host' });
      const other = getPgPool(freshConfig());

      pgCache.delete('missing-database');
      expect(callback).not.toHaveBeenCalled();

      pgCache.delete(cfg.database);
      await pgCache.waitForDisposals();

      expect(first.end).toHaveBeenCalledTimes(1);
      expect(second.end).toHaveBeenCalledTimes(1);
      expect(other.end).not.toHaveBeenCalled();
      expect(callback.mock.calls).toEqual([[cfg.database], [cfg.database]]);
    } finally {
      unregister();
    }
  });

  it('separates explicit TLS policies and evicts only the requested pool', async () => {
    const cfg = freshConfig();
    const encrypted = getPgPool({ ...cfg, ssl: true });
    const unencrypted = getPgPool({ ...cfg, ssl: false });
    expect(encrypted).not.toBe(unencrypted);
    expect(encrypted.options.ssl).toBe(true);
    expect(unencrypted.options.ssl).toBe(false);
    pgCache.deletePool(encrypted);
    await pgCache.waitForDisposals();
    expect(encrypted.ended).toBe(true);
    expect(getPgPool({ ...cfg, ssl: false })).toBe(unencrypted);
  });

  it('does not cache a failed pool creation', () => {
    const cfg = freshConfig();
    const pool = createMockPool();
    const factory = jest.fn(() => pool).mockImplementationOnce(() => {
      throw new Error('pool creation failed');
    });
    registerPgPoolFactory(factory);

    expect(() => getPgPool(cfg)).toThrow('pool creation failed');
    expect(getPgPool(cfg)).toBe(pool);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('rejects getPgPool without invoking the factory while close() awaits disposal, then recovers after close()', async () => {
    let releaseEnd!: () => void;
    const endGate = new Promise<void>((resolve) => {
      releaseEnd = resolve;
    });
    const firstPool = {
      query: jest.fn(),
      connect: jest.fn(),
      end: jest.fn(() => endGate)
    } as unknown as pg.Pool;
    const secondPool = createMockPool();
    const factory = jest.fn<pg.Pool, [any]>()
      .mockReturnValueOnce(firstPool)
      .mockReturnValueOnce(secondPool);
    registerPgPoolFactory(factory);

    const firstCfg = freshConfig();
    const secondCfg = freshConfig();
    expect(getPgPool(firstCfg)).toBe(firstPool);
    expect(factory).toHaveBeenCalledTimes(1);

    const closing = pgCache.close();
    expect(pgCache.isClosed).toBe(true);

    expect(() => getPgPool(secondCfg)).toThrow(/Cannot add to cache after it has been closed/);
    expect(factory).toHaveBeenCalledTimes(1);

    releaseEnd();
    await closing;
    expect(pgCache.isClosed).toBe(false);

    expect(getPgPool(secondCfg)).toBe(secondPool);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('ends the newly created pool if pgCache.set() throws after factory() returns', () => {
    const cfg = freshConfig();
    const pool = createMockPool();
    const factory = jest.fn(() => pool);
    registerPgPoolFactory(factory);

    const setSpy = jest.spyOn(pgCache, 'set').mockImplementationOnce(() => {
      throw new Error('cache set failed');
    });

    try {
      expect(() => getPgPool(cfg)).toThrow('cache set failed');
      expect(factory).toHaveBeenCalledTimes(1);
      expect(pool.end).toHaveBeenCalledTimes(1);
    } finally {
      setSpy.mockRestore();
    }
  });

  it('falls back to defaultPgPoolFactory when nothing is registered', () => {
    const cfg = freshConfig();
    // defaultPgPoolFactory builds a real pg.Pool but does NOT connect until a
    // query runs, so this is safe without a live server.
    const pool = getPgPool(cfg);
    expect(pool).toBeInstanceOf(pg.Pool);
    pgCache.delete(cfg.database);
  });

  it('defaultPgPoolFactory returns a pg.Pool', () => {
    const pool = defaultPgPoolFactory(freshConfig());
    expect(pool).toBeInstanceOf(pg.Pool);
    return pool.end();
  });
});
