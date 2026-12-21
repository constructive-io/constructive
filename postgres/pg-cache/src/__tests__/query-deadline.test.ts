// A connection can go silent without being closed: its server vanished, the
// network drops its packets, or PostgreSQL stopped answering. Nothing arrives,
// not even an error. A query on it must fail at the pool's query deadline and
// take the connection with it, so the next caller gets a fresh one.

import { randomUUID } from 'crypto';
import net from 'net';
import pg from 'pg';

import { defaultPgPoolFactory, getPgPool, getPgPoolConfig, getPgQueryTimeout, pgCache } from '../index';

/**
 * Stands in for PostgreSQL: completes the startup handshake, then answers
 * simple queries only while `answering` is set.
 */
const startFakePostgres = async (answerDelayMillis = 0) => {
  const state = { answering: false, opened: 0, closed: 0 };
  const sockets = new Set<net.Socket>();
  const message = (type: string, body: Buffer): Buffer => {
    const header = Buffer.alloc(5);
    header.write(type, 0, 'latin1');
    header.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([header, body]);
  };
  const authOk = message('R', Buffer.from([0, 0, 0, 0]));
  const readyForQuery = message('Z', Buffer.from('I', 'latin1'));
  const commandComplete = message('C', Buffer.from('SELECT 0\0', 'latin1'));

  const server = net.createServer((socket) => {
    state.opened++;
    sockets.add(socket);
    socket.on('close', () => {
      sockets.delete(socket);
      state.closed++;
    });
    socket.on('error', () => {});
    let buffered = Buffer.alloc(0);
    let started = false;
    socket.on('data', (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      for (;;) {
        if (!started) {
          // The startup message has a length but no type byte.
          if (buffered.length < 4 || buffered.length < buffered.readInt32BE(0)) return;
          buffered = buffered.subarray(buffered.readInt32BE(0));
          started = true;
          socket.write(Buffer.concat([authOk, readyForQuery]));
          continue;
        }
        if (buffered.length < 5 || buffered.length < 1 + buffered.readInt32BE(1)) return;
        const type = String.fromCharCode(buffered[0]);
        buffered = buffered.subarray(1 + buffered.readInt32BE(1));
        if (type === 'Q' && state.answering) {
          setTimeout(() => socket.write(Buffer.concat([commandComplete, readyForQuery])), answerDelayMillis);
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as net.AddressInfo;
  return {
    port,
    state,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
};

/** Rejects if `promise` has not settled after `millis`, instead of waiting forever. */
const within = <T>(promise: Promise<T>, millis: number): Promise<T> =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`still waiting after ${millis} ms`)), millis).unref();
    })
  ]);

const poolFor = (port: number, queryTimeoutMillis?: number): pg.Pool =>
  defaultPgPoolFactory({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: 'x',
    database: `query_deadline_${randomUUID()}`,
    pool: { max: 2, queryTimeoutMillis }
  }) as pg.Pool;

const waitFor = async (condition: () => boolean, timeoutMillis = 2000): Promise<void> => {
  const deadline = Date.now() + timeoutMillis;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('condition not reached');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const withEnv = async (vars: Record<string, string | undefined>, run: () => void | Promise<void>) => {
  const saved = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(vars)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await run();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

describe('query deadline', () => {
  let fake: Awaited<ReturnType<typeof startFakePostgres>>;
  let pool: pg.Pool | undefined;

  afterEach(async () => {
    await fake?.close();
    // A client a failed test never released would hold pool.end() forever.
    await within(pool?.end() ?? Promise.resolve(), 1000).catch(() => {});
    pool = undefined;
  });

  it('fails a query the server never answers, and closes its connection', async () => {
    fake = await startFakePostgres();
    pool = poolFor(fake.port, 300);
    const client = await pool.connect();

    const started = Date.now();
    await expect(within(client.query('SELECT 1'), 3000)).rejects.toMatchObject({
      code: 'ETIMEDOUT',
      message: expect.stringContaining('did not answer within 300 ms')
    });
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);

    // What a caller does next (@dataplan/pg issues a ROLLBACK on the same
    // client) fails at once instead of waiting out another deadline.
    const next = Date.now();
    const rollback = within(client.query('ROLLBACK'), 3000);
    await expect(rollback).rejects.toThrow();
    await expect(rollback).rejects.toMatchObject({ cause: { code: 'ETIMEDOUT' } });
    expect(Date.now() - next).toBeLessThan(250);

    // Released without an error, as @dataplan/pg does: the pool still drops it.
    client.release();
    expect(pool.totalCount).toBe(0);
    await waitFor(() => fake.state.closed === 1);

    // The next caller gets a fresh connection, which works.
    fake.state.answering = true;
    await expect(pool.query('SELECT 1')).resolves.toMatchObject({ command: 'SELECT' });
    expect(fake.state.opened).toBe(2);
  });

  it('bounds pool.query, which hands node-postgres a callback', async () => {
    fake = await startFakePostgres();
    pool = poolFor(fake.port, 300);

    await expect(within(pool.query('SELECT 1'), 3000)).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    expect(pool.totalCount).toBe(0);
    await waitFor(() => fake.state.closed === 1);
  });

  it('leaves a connection whose queries are answered in time alone', async () => {
    fake = await startFakePostgres(100);
    fake.state.answering = true;
    pool = poolFor(fake.port, 300);
    const client = await pool.connect();

    await client.query('SELECT 1');
    // Past the first query's deadline: its timer must not fire after the answer.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await client.query('SELECT 2');
    client.release();

    expect(pool.totalCount).toBe(1);
    expect(fake.state.closed).toBe(0);
  });

  it('closes the connection when the caller\'s own query_timeout fails a query', async () => {
    fake = await startFakePostgres();
    pool = poolFor(fake.port, 5000);
    const client = await pool.connect();

    // node-postgres fails the query here but would keep the unanswered query
    // pending on the connection.
    const config = { text: 'SELECT 1', query_timeout: 100 } as pg.QueryConfig;
    await expect(within(client.query(config), 3000)).rejects.toThrow('Query read timeout');
    await waitFor(() => fake.state.closed === 1);

    client.release();
    expect(pool.totalCount).toBe(0);
  });

  it('leaves no timer behind when node-postgres rejects a query synchronously', async () => {
    fake = await startFakePostgres();
    fake.state.answering = true;
    pool = poolFor(fake.port, 200);
    const client = await pool.connect();

    const invalid = { text: 'SELECT 1', callback: 'not a function' } as unknown as pg.QueryConfig;
    expect(() => client.query(invalid)).toThrow(TypeError);
    await new Promise((resolve) => setTimeout(resolve, 400));

    await expect(within(client.query('SELECT 2'), 3000)).resolves.toMatchObject({ command: 'SELECT' });
    expect(fake.state.closed).toBe(0);
    client.release();
  });

  it('treats a deadline beyond Node\'s timer range as the longest one', async () => {
    fake = await startFakePostgres(100);
    fake.state.answering = true;
    // setTimeout would fire this after 1 ms and close a healthy connection.
    pool = poolFor(fake.port, 3_000_000_000);
    const client = await pool.connect();

    await expect(within(client.query('SELECT 1'), 3000)).resolves.toMatchObject({ command: 'SELECT' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(within(client.query('SELECT 2'), 3000)).resolves.toMatchObject({ command: 'SELECT' });
    expect(fake.state.closed).toBe(0);
    client.release();
  });

  it('never closes a connection without a deadline', async () => {
    await withEnv({ PG_POOL_QUERY_TIMEOUT_MS: undefined }, async () => {
      fake = await startFakePostgres();
      pool = poolFor(fake.port);
      const client = await pool.connect();

      let settled = false;
      const pending = client.query('SELECT 1').then(
        () => (settled = true),
        () => (settled = true)
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
      expect(fake.state.closed).toBe(0);

      client.release(true);
      await pending;
    });
  });

  it('enforces the shortest deadline requested for a cached pool on existing clients', async () => {
    fake = await startFakePostgres();
    const config = {
      host: '127.0.0.1',
      port: fake.port,
      user: 'postgres',
      password: 'x',
      database: `query_deadline_${randomUUID()}`
    };
    pool = getPgPool({ ...config, pool: { queryTimeoutMillis: 0 } });
    const client = await pool.connect();
    try {
      expect(getPgPool({ ...config, pool: { queryTimeoutMillis: 1000 } })).toBe(pool);
      expect(getPgPool({ ...config, pool: { queryTimeoutMillis: 200 } })).toBe(pool);
      expect(getPgPool({ ...config, pool: { queryTimeoutMillis: 3000 } })).toBe(pool);
      expect(getPgPool({ ...config, pool: { queryTimeoutMillis: 0 } })).toBe(pool);
      await expect(within(client.query('SELECT 1'), 2000)).rejects.toMatchObject({
        code: 'ETIMEDOUT',
        message: expect.stringContaining('did not answer within 200 ms')
      });
    } finally {
      client.release();
      pgCache.delete(config.database);
      await pgCache.waitForDisposals();
      pool = undefined;
    }
  });
});

describe('pool timeouts configuration', () => {
  it('turns TCP keepalive on with a 10 s delay unless configured', async () => {
    await withEnv({ PG_POOL_KEEPALIVE_INITIAL_DELAY_MS: undefined }, () => {
      expect(getPgPoolConfig()).toMatchObject({ keepAlive: true, keepAliveInitialDelayMillis: 10000 });
      expect(getPgPoolConfig({ keepAliveInitialDelayMillis: 2500 })).toMatchObject({
        keepAlive: true,
        keepAliveInitialDelayMillis: 2500
      });
    });
    await withEnv({ PG_POOL_KEEPALIVE_INITIAL_DELAY_MS: '30000' }, () => {
      expect(getPgPoolConfig().keepAliveInitialDelayMillis).toBe(30000);
    });
  });

  it('sets no query deadline unless the caller or PG_POOL_QUERY_TIMEOUT_MS does', async () => {
    await withEnv({ PG_POOL_QUERY_TIMEOUT_MS: undefined }, () => {
      expect(getPgQueryTimeout()).toBe(0);
      expect(getPgQueryTimeout(undefined, 130000)).toBe(130000);
      expect(getPgQueryTimeout({ queryTimeoutMillis: 5000 }, 130000)).toBe(5000);
    });
    await withEnv({ PG_POOL_QUERY_TIMEOUT_MS: '45000' }, () => {
      expect(getPgQueryTimeout()).toBe(45000);
      expect(getPgQueryTimeout(undefined, 130000)).toBe(45000);
      expect(getPgQueryTimeout({ queryTimeoutMillis: 0 }, 130000)).toBe(0);
    });
  });

  it('starts connections with the session settings asked for, as startup options', async () => {
    await withEnv({ PGOPTIONS: undefined }, () => {
      expect(getPgPoolConfig().options).toBeUndefined();
      expect(getPgPoolConfig({ sessionSettings: {} }).options).toBeUndefined();
      expect(getPgPoolConfig({
        sessionSettings: { jit_optimize_above_cost: '-1', application_name: 'a b\\c\td\ne' }
      }).options).toBe('-c jit_optimize_above_cost=-1 -c application_name=a\\ b\\\\c\\\td\\\ne');
    });

    await withEnv({ PGOPTIONS: '-c timezone=UTC' }, () => {
      expect(getPgPoolConfig().options).toBeUndefined();
      expect(getPgPoolConfig({
        sessionSettings: { jit_optimize_above_cost: '-1' }
      }).options).toBe('-c timezone=UTC -c jit_optimize_above_cost=-1');
    });

    await withEnv({ PGOPTIONS: '   ' }, () => {
      expect(getPgPoolConfig({
        sessionSettings: { jit_optimize_above_cost: '-1' }
      }).options).toBe('-c jit_optimize_above_cost=-1');
    });
  });
});
