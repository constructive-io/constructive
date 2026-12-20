// A checked-out client reports a dropped connection as an 'error' event on the
// client itself, and pg-pool does not listen while the client is checked out.
// Every client the default pool connects must carry its own listener, or that
// event ends the process.

import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import pg from 'pg';

import { defaultPgPoolFactory, getPgPool, pgCache } from '../index';

const freshConfig = () => ({
  database: `client_errors_${randomUUID()}`,
  host: 'localhost',
  port: 5432,
  user: 'postgres',
  password: 'x'
});

describe('defaultPgPoolFactory client errors', () => {
  it('gives every connected client an error listener of its own', async () => {
    // defaultPgPoolFactory does not connect until a query runs, so this needs
    // no server; the client stands in for one the pool has just connected.
    const pool = defaultPgPoolFactory(freshConfig());
    expect(pool).toBeInstanceOf(pg.Pool);
    const client = new EventEmitter();

    (pool as pg.Pool).emit('connect', client as unknown as pg.PoolClient);

    expect(client.listenerCount('error')).toBe(1);
    expect(() =>
      client.emit('error', new Error('Connection terminated unexpectedly'))
    ).not.toThrow();

    await pool.end();
  });
});

// A session-level role or setting stays on a pooled connection after the
// transaction that made it. A pool asked to reset sessions resets each client
// it takes back, ahead of the next caller's first query, and closes one it
// cannot reset.
describe('defaultPgPoolFactory session reset', () => {
  const RESET = 'SET SESSION AUTHORIZATION DEFAULT; RESET ALL';

  const released = (
    pool: pg.Pool,
    { err, txStatus = 'I', ending = false, resetFails = false }:
      { err?: Error; txStatus?: string; ending?: boolean; resetFails?: boolean } = {}
  ) => {
    const client = {
      _ending: ending,
      _queryable: true,
      getTransactionStatus: () => txStatus,
      query: resetFails
        ? jest.fn().mockRejectedValue(new Error('reset refused'))
        : jest.fn().mockResolvedValue({ rows: [] }),
      connection: { stream: { destroy: jest.fn() } }
    };
    pool.emit('release', err, client as unknown as pg.PoolClient);
    return { query: client.query, destroy: client.connection.stream.destroy };
  };

  const resettingPool = () =>
    defaultPgPoolFactory({ ...freshConfig(), pool: { resetSessionOnRelease: true } }) as pg.Pool;

  it('resets each released client when the pool is configured to', async () => {
    const pool = resettingPool();
    const { query, destroy } = released(pool);
    expect(query).toHaveBeenCalledWith(RESET);
    expect(destroy).not.toHaveBeenCalled();
    await pool.end();
  });

  it('skips a client the pool destroys or is about to remove', async () => {
    const pool = resettingPool();
    expect(released(pool, { err: new Error('broken') }).query).not.toHaveBeenCalled();
    expect(released(pool, { ending: true }).query).not.toHaveBeenCalled();
    await pool.end();
  });

  it('closes a client released inside a transaction instead of resetting it', async () => {
    const pool = resettingPool();
    const { query, destroy } = released(pool, { txStatus: 'T' });
    expect(query).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(1);
    await pool.end();
  });

  it('closes a client whose reset fails', async () => {
    const pool = resettingPool();
    const { destroy } = released(pool, { resetFails: true });
    await new Promise((resolve) => setImmediate(resolve));
    expect(destroy).toHaveBeenCalledTimes(1);
    await pool.end();
  });

  it('leaves sessions alone by default', async () => {
    const pool = defaultPgPoolFactory(freshConfig()) as pg.Pool;
    expect(released(pool).query).not.toHaveBeenCalled();
    await pool.end();
  });

  it('turns the reset on for a cached pool when a later caller asks for it', async () => {
    const config = freshConfig();
    const pool = getPgPool(config);
    try {
      expect(released(pool).query).not.toHaveBeenCalled();
      expect(getPgPool({ ...config, pool: { resetSessionOnRelease: true } })).toBe(pool);
      expect(getPgPool({ ...config, pool: { resetSessionOnRelease: false } })).toBe(pool);
      expect(released(pool).query).toHaveBeenCalledWith(RESET);
    } finally {
      pgCache.delete(config.database);
      await pgCache.waitForDisposals();
    }
  });
});
