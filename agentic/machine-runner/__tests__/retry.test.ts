import path from 'path';

import { backoffDelay, classifyError, diagnoseNetwork, heartbeatPath, NetworkProbes } from '../src';

const probes = (overrides: Partial<NetworkProbes> = {}): NetworkProbes => ({
  hasInterface: () => true,
  reachIp: async () => true,
  lookup: async () => '203.0.113.7',
  resolveDirect: async () => ['203.0.113.7'],
  connect: async () => {},
  ...overrides
});

const fails = async (): Promise<never> => {
  throw Object.assign(new Error('nope'), { code: 'ECONNREFUSED' });
};

describe('backoffDelay', () => {
  it('doubles from 1s to a 60s cap, jittered into the upper half of each step', () => {
    expect([0, 1, 2, 6, 500].map(n => backoffDelay(n, undefined, undefined, () => 1)))
      .toEqual([1_000, 2_000, 4_000, 60_000, 60_000]);
    expect(backoffDelay(500, undefined, undefined, () => 0)).toBe(30_000);
  });
});

describe('classifyError', () => {
  it.each(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', '57P01', '08006', '08001'])(
    'retries %s',
    code => expect(classifyError({ code })).toBe('transient')
  );

  it('gives up only on rejected credentials and requests', () => {
    expect([401, 403, 400, 422].map(status => classifyError({ status }))).toEqual(Array(4).fill('fatal'));
    expect(classifyError({ code: '28P01' })).toBe('fatal');
    expect([502, 503, 504, 429].map(status => classifyError({ status }))).toEqual(Array(4).fill('transient'));
  });
});

describe('diagnoseNetwork', () => {
  const layerOf = async (url: string, overrides: Partial<NetworkProbes>) =>
    (await diagnoseNetwork(url, 'HTTP 503', probes(overrides))).layer;
  const url = 'wss://relay.example.com';

  it('reports the lowest failing layer', async () => {
    expect(await layerOf(url, { hasInterface: () => false })).toBe('interface');
    expect(await layerOf(url, { reachIp: async () => false, connect: fails })).toBe('ip');
    expect(await layerOf(url, { lookup: fails })).toBe('dns');
    expect(await layerOf(url, { connect: fails })).toBe('tls');
    expect(await layerOf(url, {})).toBe('endpoint');
  });

  it('does not blame the network for blocked public IPs when the target answers', async () => {
    expect(await layerOf(url, { reachIp: async () => false })).toBe('endpoint');
  });

  it.each([
    'relay',
    'relay.local',
    'relay.svc.cluster.internal',
    'relay.lan',
    'relay.CORP',
    'relay.home',
    'relay.home.arpa',
    'relay.localhost',
    'relay.internal.'
  ])('does not send the private name %s to public DNS', async host => {
    const resolveDirect = jest.fn(async () => ['203.0.113.7']);
    const diagnosis = await diagnoseNetwork(`wss://${host}`, 'x', probes({ lookup: fails, resolveDirect }));

    expect(diagnosis.layer).toBe('dns');
    expect(diagnosis.message).toContain('public DNS was not asked');
    expect(resolveDirect).not.toHaveBeenCalled();
  });

  it('asks public DNS about a public name', async () => {
    const resolveDirect = jest.fn(async () => ['203.0.113.7']);
    await diagnoseNetwork(url, 'x', probes({ lookup: fails, resolveDirect }));
    expect(resolveDirect).toHaveBeenCalledWith('relay.example.com');
  });

  it('does not probe the network for a loopback relay', async () => {
    expect(await layerOf('ws://127.0.0.1:1', { hasInterface: () => false })).toBe('endpoint');
  });
});

describe('heartbeatPath', () => {
  it('gives sibling configs their own file', () => {
    expect(['a.json', 'b.json'].map(name => heartbeatPath(path.join('etc', name)))).toEqual([
      path.join('etc', 'a.heartbeat.json'),
      path.join('etc', 'b.heartbeat.json')
    ]);
  });
});
