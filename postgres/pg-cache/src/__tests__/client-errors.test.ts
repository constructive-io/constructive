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
      _errorAllQueries: jest.fn(),
      getTransactionStatus: () => txStatus,
      query: jest.fn((_sql: string, cb?: (e: Error | null, res?: unknown) => void) => {
        if (cb) {
          cb(resetFails ? new Error('reset refused') : null, resetFails ? undefined : { rows: [] });
          return undefined;
        }
        return resetFails
          ? Promise.reject(new Error('reset refused'))
          : Promise.resolve({ rows: [] });
      }),
      connection: { stream: { destroy: jest.fn() } }
    };
    pool.emit('release', err, client as unknown as pg.PoolClient);
    return {
      client,
      query: client.query,
      destroy: client.connection.stream.destroy,
      errorAllQueries: client._errorAllQueries
    };
  };

  const resettingPool = () =>
    defaultPgPoolFactory({ ...freshConfig(), pool: { resetSessionOnRelease: true } }) as pg.Pool;

  it('resets each released client when the pool is configured to', async () => {
    const pool = resettingPool();
    const { query, destroy } = released(pool);
    expect(query).toHaveBeenCalledWith(RESET, expect.any(Function));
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
    const { client, query, destroy } = released(pool, { txStatus: 'T' });
    expect(query).not.toHaveBeenCalled();
    expect(client._queryable).toBe(false);
    expect(destroy).toHaveBeenCalledTimes(1);
    await pool.end();
  });

  it('removes an in-transaction client from pg-pool instead of handing it to a waiter', async () => {
    const pool = defaultPgPoolFactory({
      ...freshConfig(),
      pool: { max: 1, resetSessionOnRelease: true }
    }) as pg.Pool & { Client: unknown };

    let nextId = 0;
    class FakeClient extends EventEmitter {
      id = ++nextId;
      _queryable = true;
      _ending = false;
      _txStatus = 'I';
      connection = {
        stream: {
          destroy: (err?: Error) => {
            process.nextTick(() => {
              this._queryable = false;
              this.emit('error', err || new Error('destroyed'));
            });
          }
        }
      };
      connect(cb: (err: Error | null) => void) {
        process.nextTick(() => cb(null));
      }
      getTransactionStatus() {
        return this._txStatus;
      }
      query(_sql: string, cb?: (err: Error | null, res?: unknown) => void) {
        if (cb) cb(null, { rows: [] });
        return Promise.resolve({ rows: [] });
      }
      end(cb?: () => void) {
        this._ending = true;
        if (cb) process.nextTick(cb);
      }
    }
    pool.Client = FakeClient;

    const first = await pool.connect() as unknown as FakeClient & pg.PoolClient;
    first._txStatus = 'T';
    const waiter = pool.connect() as unknown as Promise<FakeClient & pg.PoolClient>;
    first.release();

    const second = await waiter;
    expect(second).not.toBe(first);
    expect(second._queryable).toBe(true);
    second.release();
    await pool.end();
  });

  it('closes a client whose reset fails', async () => {
    const pool = resettingPool();
    const { client, destroy, errorAllQueries } = released(pool, { resetFails: true });
    expect(client._queryable).toBe(false);
    expect(errorAllQueries).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
    await pool.end();
  });

  it('aborts a queued next-caller query before ReadyForQuery can send it after a failed reset', async () => {
    const pool = resettingPool();
    const sent: string[] = [];
    const con = Object.assign(new EventEmitter(), {
      _connecting: true,
      parsedStatements: {},
      stream: {
        destroyed: false,
        destroy() {
          this.destroyed = true;
        }
      },
      query(text: string) {
        sent.push(text);
      },
      end() {}
    });

    const client = new pg.Client({ connection: con } as unknown as pg.ClientConfig) as pg.Client & {
      _connected: boolean;
      _txStatus: string;
      _attachListeners: (c: EventEmitter) => void;
      readyForQuery: boolean;
    };
    client._connected = true;
    client._txStatus = 'I';
    client._attachListeners(con);
    client.readyForQuery = true;

    // Simulate release triggering RESET_SESSION, followed immediately by a waiting caller queueing a query.
    pool.emit('release', undefined, client as unknown as pg.PoolClient);
    const nextQuery = client.query('SELECT sensitive_write()');

    // PostgreSQL sends ErrorResponse + ReadyForQuery in the same TCP chunk.
    const resetError = new Error('reset refused');
    con.emit('errorMessage', resetError);
    con.emit('readyForQuery', { status: 'I' });

    await expect(nextQuery).rejects.toThrow('reset refused');
    expect(sent).toEqual([RESET]);
    expect(con.stream.destroyed).toBe(true);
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
      expect(released(pool).query).toHaveBeenCalledWith(RESET, expect.any(Function));
    } finally {
      pgCache.delete(config.database);
      await pgCache.waitForDisposals();
    }
  });
});
