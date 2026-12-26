// (a) 15 minutes with no network, and a socket that goes half-open.
// (b) DNS broken while raw IP works.
// The clock is faked, so the real backoff, liveness and alert timings run.

import { encodeFrame } from '@constructive-db/machine-protocol';
import { Logger } from '@pgpmjs/logger';
import fs from 'fs';
import { LookupFunction } from 'net';
import os from 'os';
import path from 'path';

import { diagnoseNetwork, EnrollmentRunner, MachineRunner, NetworkProbes, RunnerAlert } from '../src';

type Network = 'up' | 'down' | 'dns-broken';

const mockRelay = { network: 'up' as Network, dials: [] as number[], sockets: [] as any[] };

jest.mock('ws', () => {
  const { EventEmitter } = jest.requireActual('events');
  class FakeSocket extends EventEmitter {
    static OPEN = 1;
    readyState = 0;
    lookup?: LookupFunction;

    constructor(_url: URL, options: { handshakeTimeout: number; lookup?: LookupFunction }) {
      super();
      this.lookup = options.lookup;
      mockRelay.dials.push(Date.now());
      mockRelay.sockets.push(this);
      if (mockRelay.network === 'up') {
        setTimeout(() => this.accept(), 10);
      } else if (mockRelay.network === 'dns-broken') {
        setTimeout(() => this.fail('getaddrinfo ENOTFOUND relay.example.com'), 10);
      } else {
        setTimeout(() => this.fail('Opening handshake has timed out'), options.handshakeTimeout);
      }
    }

    accept() {
      this.readyState = 1;
      this.emit('open');
      this.emit('message', Buffer.from(encodeFrame({
        type: 'enrolled',
        machineId: 'm',
        principalId: 'p',
        credential: 'short-lived',
        expiresAt: Math.floor(Date.now() / 1000) + 900
      })));
    }

    fail(message: string) {
      this.emit('error', new Error(message));
      this.terminate();
    }

    ping() {
      // A dead network swallows the ping and nothing closes.
      if (mockRelay.network === 'up') this.emit('pong');
    }

    send() {}
    close() {}

    terminate() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emit('close');
    }
  }
  return { WebSocket: FakeSocket };
});

const probes = (overrides: Partial<NetworkProbes> = {}): NetworkProbes => ({
  hasInterface: () => true,
  reachIp: async () => true,
  lookup: async () => '203.0.113.7',
  resolveDirect: async () => ['203.0.113.7'],
  connect: async () => {},
  ...overrides
});

const notFound = async (): Promise<string> => {
  throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-chaos-'));
const heartbeatFile = path.join(dir, 'heartbeat.json');
const heartbeat = () => JSON.parse(fs.readFileSync(heartbeatFile, 'utf8'));

const boot = (networkProbes: NetworkProbes) => {
  const alerts: RunnerAlert[] = [];
  const runner = new MachineRunner({
    enrollments: [{ machineId: 'm', relayUrl: 'wss://relay.example.com', token: 't', database: 'd' }],
    policy: { allowedCommands: [], cwd: process.cwd() },
    logger: new Logger('runner-chaos'),
    heartbeatFile,
    onAlert: alert => alerts.push(alert),
    diagnose: (url, cause) => diagnoseNetwork(url, cause, networkProbes)
  });
  runner.start();
  return { runner, alerts };
};

beforeEach(() => {
  jest.useFakeTimers();
  mockRelay.network = 'up';
  mockRelay.dials = [];
  mockRelay.sockets = [];
});

afterEach(() => jest.useRealTimers());

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

it.each(['wss:', 'https:', 'ws:'])('attaches the DNS fallback only to TLS relay dials (%s)', protocol => {
  const lookup = jest.fn();
  const runner = new EnrollmentRunner({
    enrollment: { machineId: 'm', relayUrl: `${protocol}//relay.example.com`, token: 't', database: 'd' },
    policy: { allowedCommands: [], cwd: process.cwd() },
    logger: new Logger('runner-chaos'),
    lookup
  });
  try {
    runner.start();
    expect(mockRelay.sockets[0].lookup).toBe(protocol === 'ws:' ? undefined : lookup);
  } finally {
    runner.stop();
  }
});

it('notices a half-open socket, keeps dialing for 15 minutes, alerts once and reconnects', async () => {
  const { runner, alerts } = boot(probes({ reachIp: async () => false, lookup: notFound, resolveDirect: notFound as any }));
  await jest.advanceTimersByTimeAsync(10_000);
  expect(heartbeat().runners[0].state).toBe('connected');

  mockRelay.network = 'down';
  await jest.advanceTimersByTimeAsync(15 * 60_000);

  const gaps = mockRelay.dials.slice(1).map((at, i) => at - mockRelay.dials[i]);
  // Never more than the 60s cap plus the 10s handshake apart, after liveness gave up.
  expect(Math.max(...gaps.slice(1))).toBeLessThanOrEqual(70_000);
  expect(mockRelay.dials.length).toBeGreaterThan(15);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]).toMatchObject({ state: 'degraded', layer: 'dns' });
  expect(heartbeat().runners[0]).toMatchObject({ state: 'degraded' });
  expect(Date.now() - heartbeat().writtenAt).toBeLessThanOrEqual(10_000);

  mockRelay.network = 'up';
  await jest.advanceTimersByTimeAsync(75_000);
  expect(runner.runners[0].connected).toBe(true);
  expect(heartbeat().runners[0].state).toBe('connected');
  expect(alerts).toHaveLength(1);
  runner.stop();
});

it('names DNS as the failing layer when raw IP works, then recovers', async () => {
  mockRelay.network = 'dns-broken';
  const { runner, alerts } = boot(probes({ lookup: notFound }));
  await jest.advanceTimersByTimeAsync(6 * 60_000);

  expect(alerts).toHaveLength(1);
  expect(alerts[0].layer).toBe('dns');
  expect(alerts[0].detail).toBe(
    'DNS lookup for relay.example.com failing through the system resolver (ENOTFOUND); ' +
      'a direct DNS query answers 203.0.113.7; raw network OK'
  );

  mockRelay.network = 'up';
  await jest.advanceTimersByTimeAsync(61_000);
  expect(runner.runners[0].connected).toBe(true);
  runner.stop();
});

it('resets the backoff only once the relay enrolls the runner', async () => {
  mockRelay.network = 'down';
  const { runner } = boot(probes());
  await jest.advanceTimersByTimeAsync(5 * 60_000);
  mockRelay.network = 'up';
  await jest.advanceTimersByTimeAsync(61_000);

  const before = mockRelay.dials.length;
  mockRelay.sockets[before - 1].terminate();
  await jest.advanceTimersByTimeAsync(1_000);
  expect(mockRelay.dials.length).toBe(before + 1);
  runner.stop();
});

describe('a relay that refuses the upgrade', () => {
  const refuse = (status: number) =>
    mockRelay.sockets[mockRelay.sockets.length - 1].emit('unexpected-response', {}, { statusCode: status });

  beforeEach(() => {
    // Sockets stay pending until the test answers them.
    mockRelay.network = 'down';
  });

  it('stops only after the enrollment token is rejected twice, and alerts at once', async () => {
    const { runner, alerts } = boot(probes());
    refuse(401);
    expect(runner.runners[0].health.state).toBe('degraded');
    await jest.advanceTimersByTimeAsync(1_000);
    refuse(401);

    expect(runner.runners[0].health.state).toBe('fatal');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail).toContain('rejected the enrollment token (HTTP 401)');
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(mockRelay.dials).toHaveLength(2);
    runner.stop();
  });

  it.each([400, 422])('reports HTTP %i as an invalid request, not a rejected token', async status => {
    const { runner, alerts } = boot(probes());
    refuse(status);
    await jest.advanceTimersByTimeAsync(1_000);
    refuse(status);

    expect(runner.runners[0].health.state).toBe('fatal');
    expect(alerts[0].detail).toContain(`invalid (HTTP ${status})`);
    expect(alerts[0].detail).not.toContain('enrollment token');
    runner.stop();
  });

  it.each([400, 503])('does not count HTTP %i toward the token rejections', async status => {
    const { runner } = boot(probes());
    for (const answer of [401, status, 401]) {
      refuse(answer);
      await jest.advanceTimersByTimeAsync(5_000);
    }
    expect(runner.runners[0].health.state).not.toBe('fatal');
    runner.stop();
  });

  it.each([502, 503, 504, 404])('keeps dialing on HTTP %i', async status => {
    const { runner } = boot(probes());
    for (let i = 0; i < 5; i++) {
      refuse(status);
      await jest.advanceTimersByTimeAsync(60_000);
    }
    expect(mockRelay.dials.length).toBeGreaterThan(5);
    expect(runner.runners[0].health.state).not.toBe('fatal');
    runner.stop();
  });
});
