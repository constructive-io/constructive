import { EventEmitter, once } from 'events';
import http from 'http';
import type { AddressInfo } from 'net';
import { PassThrough } from 'stream';

import { RequestDrain, stopOnSignals } from '../shutdown';

interface Reply {
  status?: number;
  connection?: string;
  body?: string;
  error?: string;
}

const get = (port: number, path: string, agent: http.Agent): Promise<Reply> =>
  new Promise(resolve => {
    http
      .get({ host: '127.0.0.1', port, path, agent }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', chunk => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, connection: res.headers.connection, body }));
        res.on('error', error => resolve({ error: (error as NodeJS.ErrnoException).code ?? error.message }));
      })
      .on('error', error => resolve({ error: (error as NodeJS.ErrnoException).code ?? error.message }));
  });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('RequestDrain', () => {
  let httpServer: http.Server;
  let port: number;
  let drain: RequestDrain;
  let upgraded: Set<PassThrough>;
  let agent: http.Agent;
  const started: string[] = [];
  const release = new Map<string, () => void>();

  beforeEach(async () => {
    started.length = 0;
    release.clear();
    upgraded = new Set();
    // `/wait/<id>` answers when the test releases it; `/stream/<id>` sends its
    // headers at once and finishes when released.
    httpServer = http.createServer((req, res) => {
      const [, kind, id] = (req.url ?? '').split('/');
      started.push(id);
      if (kind === 'stream') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.write('partial ');
      }
      release.set(id, () => res.end(id));
    });
    drain = new RequestDrain(httpServer, upgraded);
    httpServer.listen(0, '127.0.0.1');
    await once(httpServer, 'listening');
    port = (httpServer.address() as AddressInfo).port;
    agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  });

  afterEach(async () => {
    agent.destroy();
    httpServer.closeAllConnections();
    if (httpServer.listening) await new Promise(resolve => httpServer.close(resolve));
  });

  const until = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !check(); i += 1) await sleep(10);
    expect(check()).toBe(true);
  };

  it('finishes in-flight requests, closes their connections and refuses new ones', async () => {
    // Two keep-alive connections: one stays idle, the other gets a slow request.
    const warm = [get(port, '/wait/w1', agent), get(port, '/wait/w2', agent)];
    await until(() => started.includes('w1') && started.includes('w2'));
    release.get('w1')!();
    release.get('w2')!();
    for (const reply of await Promise.all(warm)) expect(reply.connection).toBe('keep-alive');
    const inFlight = get(port, '/wait/slow', agent);
    await until(() => started.includes('slow'));
    expect(drain.inFlight).toBe(1);

    const socket = new PassThrough();
    upgraded.add(socket);
    const draining = drain.drain(5000);
    expect(drain.isDraining).toBe(true);
    expect(socket.destroyed).toBe(true);
    expect(await get(port, '/wait/new', new http.Agent())).toEqual({ error: 'ECONNREFUSED' });

    const releasedAt = Date.now();
    release.get('slow')!();
    expect(await inFlight).toEqual({ status: 200, connection: 'close', body: 'slow' });
    await expect(draining).resolves.toEqual({ abandoned: 0 });
    // Neither connection was left to idle out (keepAliveTimeout is 5 s).
    expect(Date.now() - releasedAt).toBeLessThan(1000);
    expect(httpServer.listening).toBe(false);
  });

  it('closes a streamed response\'s connection as soon as the response ends', async () => {
    const streamed = get(port, '/stream/s1', agent);
    await until(() => started.includes('s1'));
    const draining = drain.drain(10000);
    await sleep(50);
    const endedAt = Date.now();
    release.get('s1')!();
    // Headers went out before the drain, so the response keeps keep-alive...
    expect(await streamed).toEqual({ status: 200, connection: 'keep-alive', body: 'partial s1' });
    // ...yet the drain does not wait for the idle connection to time out.
    await expect(draining).resolves.toEqual({ abandoned: 0 });
    expect(Date.now() - endedAt).toBeLessThan(1000);
  });

  it('hands later callers the first drain', async () => {
    expect(drain.drained).toBeNull();

    const first = drain.drain(1000);
    const second = drain.drain(5);

    expect(second).toBe(first);
    expect(drain.drained).toBe(first);
    await expect(first).resolves.toEqual({ abandoned: 0 });
  });

  it('destroys connections still busy when the grace period ends', async () => {
    const stuck = get(port, '/wait/stuck', agent);
    await until(() => started.includes('stuck'));

    const begin = Date.now();
    await expect(drain.drain(200)).resolves.toEqual({ abandoned: 1 });
    expect(Date.now() - begin).toBeGreaterThanOrEqual(190);
    expect(await stuck).toEqual({ error: 'ECONNRESET' });
    expect(httpServer.listening).toBe(false);
  });
});

describe('stopOnSignals', () => {
  const timings = { delayMs: 5000, graceMs: 15000 };
  const cleanupMs = 5000;
  let signals: EventEmitter;
  let exit: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    signals = new EventEmitter();
    exit = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const pending = (): Promise<void> => new Promise<void>(() => {
    // never settles
  });

  const deferred = () => {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  it('drains on SIGTERM and exits 0 once the target has stopped', async () => {
    const stop = deferred();
    const shutdown = jest.fn(() => stop.promise);
    stopOnSignals({ shutdown }, { timings, cleanupMs, signals, exit });

    signals.emit('SIGTERM');
    expect(shutdown).toHaveBeenCalledWith({ delayMs: 5000, graceMs: 15000 });
    expect(exit).not.toHaveBeenCalled();

    stop.resolve();
    await stop.promise;
    await Promise.resolve();
    expect(exit).toHaveBeenCalledWith(0);
    jest.advanceTimersByTime(60000);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('skips the delay on SIGINT', () => {
    const shutdown = jest.fn(pending);
    stopOnSignals({ shutdown }, { timings, cleanupMs, signals, exit });

    signals.emit('SIGINT');

    expect(shutdown).toHaveBeenCalledWith({ delayMs: 0, graceMs: 15000 });
  });

  it('exits 1 at once on a second signal', () => {
    const shutdown = jest.fn(pending);
    stopOnSignals({ shutdown }, { timings, cleanupMs, signals, exit });

    signals.emit('SIGTERM');
    signals.emit('SIGINT');

    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits 1 when the shutdown fails', async () => {
    const stop = deferred();
    stopOnSignals({ shutdown: () => stop.promise }, { timings, cleanupMs, signals, exit });

    signals.emit('SIGTERM');
    stop.reject(new Error('pool end failed'));
    await expect(stop.promise).rejects.toThrow('pool end failed');
    await Promise.resolve();

    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits 1 when the shutdown outlasts delay + grace + cleanup', () => {
    stopOnSignals({ shutdown: pending }, { timings, cleanupMs, signals, exit });

    signals.emit('SIGTERM');
    jest.advanceTimersByTime(5000 + 15000 + 5000 - 1);
    expect(exit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);

    expect(exit).toHaveBeenCalledWith(1);
  });

  it('rejects timings it could not honour before any signal arrives', () => {
    expect(() =>
      stopOnSignals({ shutdown: pending }, { timings: { delayMs: -1, graceMs: 0 }, cleanupMs, signals, exit })
    ).toThrow('shutdown delayMs must be an integer from 0 to 2147483647');
    expect(() =>
      stopOnSignals(
        { shutdown: pending },
        { timings: { delayMs: 0, graceMs: 2_147_483_647 }, cleanupMs, signals, exit }
      )
    ).toThrow('shutdown delayMs + graceMs + cleanupMs must be at most 2147483647');
    expect(signals.listenerCount('SIGTERM')).toBe(0);
  });

  it('removes its handlers', () => {
    const shutdown = jest.fn(() => Promise.resolve());
    const remove = stopOnSignals({ shutdown }, { timings, cleanupMs, signals, exit });

    remove();
    signals.emit('SIGTERM');

    expect(signals.listenerCount('SIGTERM')).toBe(0);
    expect(signals.listenerCount('SIGINT')).toBe(0);
    expect(shutdown).not.toHaveBeenCalled();
  });
});
