// (c) PostgreSQL restarts under a pool: every connection is cut, new ones are
// refused, then the server is back. A second case has it go silent instead.
// The server is a stand-in speaking just enough of the protocol, because this
// package is tested without a database.

import net from 'net';

import { getPgPool, pgCache, rebuildPgPool } from '../index';

const int16 = (value: number) => {
  const buffer = Buffer.alloc(2);
  buffer.writeInt16BE(value);
  return buffer;
};
const int32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeInt32BE(value);
  return buffer;
};
const message = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(type), int32(body.length + 4), body]);
};
const ready = message('Z', Buffer.from('I'));

/** One row with one int4 column, `pid`: the number of the connection asked. */
const answer = (backend: number) => {
  const value = Buffer.from(String(backend));
  return Buffer.concat([
    message('T', int16(1), Buffer.from('pid\0'), int32(0), int16(0), int32(23), int16(4), int32(-1), int16(0)),
    message('D', int16(1), int32(value.length), value),
    message('C', Buffer.from('SELECT 1\0')),
    ready
  ]);
};

const startFakePostgres = async () => {
  const sockets = new Set<net.Socket>();
  let backends = 0;
  let silent = false;
  const server = net.createServer(socket => {
    const backend = ++backends;
    let started = false;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.on('data', data => {
      if (silent) return;
      if (!started) {
        started = true;
        socket.write(Buffer.concat([message('R', int32(0)), ready]));
      } else if (data[0] === 'Q'.charCodeAt(0)) {
        socket.write(answer(backend));
      }
    });
  });
  const listen = (port: number) => new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve));
  await listen(0);
  const { port } = server.address() as net.AddressInfo;
  return {
    port,
    stop: async () => {
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      for (const socket of sockets) socket.destroy();
      await closed;
    },
    start: () => listen(port),
    goSilent: (value: boolean) => {
      silent = value;
    }
  };
};

let server: Awaited<ReturnType<typeof startFakePostgres>>;
const config = () => ({ host: '127.0.0.1', port: server.port, database: 'app' });
const backendPid = async () =>
  (await getPgPool(config()).query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;

beforeAll(async () => {
  server = await startFakePostgres();
});

afterAll(async () => {
  await pgCache.close();
  await server.stop();
});

it('reconnects on its own after the server restarts, without crashing or leaking', async () => {
  const pool = getPgPool(config());
  const before = await backendPid();
  const held = await pool.connect();

  await server.stop();
  await expect(held.query('SELECT 1')).rejects.toThrow();
  held.release();
  await expect(pool.query('SELECT 1')).rejects.toMatchObject({ code: 'ECONNREFUSED' });

  await server.start();
  expect(await backendPid()).not.toBe(before);
  expect(getPgPool(config())).toBe(pool);
  expect(pool.totalCount).toBe(1);
});

it('rebuilds the pool by ending the old one', async () => {
  const old = getPgPool(config());
  await backendPid();

  const [first, second] = await Promise.all([rebuildPgPool(config()), rebuildPgPool(config())]);

  expect(first).toBe(second);
  expect(first).not.toBe(old);
  expect(old.ended).toBe(true);
  expect(old.totalCount).toBe(0);
  expect((await first.query('SELECT 1')).rows).toHaveLength(1);
});

it('does not wedge on a connection that went silent', async () => {
  const endTimeoutMs = pgCache.config.endTimeoutMs;
  pgCache.config.endTimeoutMs = 200;
  const old = getPgPool(config());
  const held = await old.connect();
  server.goSilent(true);
  const stuck = expect(held.query('SELECT 1')).rejects.toThrow('did not end in time');

  await pgCache.close();
  await stuck;
  held.release();

  server.goSilent(false);
  pgCache.config.endTimeoutMs = endTimeoutMs;
  expect((await getPgPool(config()).query('SELECT 1')).rows).toHaveLength(1);
});
