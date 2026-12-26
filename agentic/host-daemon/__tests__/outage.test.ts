import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { type ConstructiveTunnelConfig, ConstructiveTunnelTransport } from '../src/tunnel-transport';
import { startRelay, until } from './test-helpers';

const connect = async (
  answer?: (dial: number) => number,
  options: Partial<ConstructiveTunnelConfig> = {},
) => {
  const relay = await startRelay(answer);
  const transport = new ConstructiveTunnelTransport({
    relayUrl: relay.url,
    databaseId: 'db',
    machineId: 'm',
    enrollmentToken: 'enroll',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'd',
    getFacts: () => ({}) as never,
    reconnectInitialMs: 10,
    reconnectMaxMs: 20,
    ...options,
  });
  const statuses: string[] = [];
  transport.onStatus((status) => statuses.push(status));
  const close = async () => {
    await transport.stop();
    await relay.close();
  };
  return { relay, transport, statuses, close };
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('tunnel reconnect', () => {
  it('revokes only when the enrollment token is refused twice, then asks rarely', async () => {
    const { relay, transport, close } = await connect(() => 401);
    transport.start();
    await until(async () => transport.status === 'revoked');
    expect(relay.dials).toHaveLength(2);
    transport.wake();
    await pause(100);
    expect(relay.dials).toHaveLength(2);
    await close();
  });

  it('counts only consecutive refusals toward revocation', async () => {
    const { relay, transport, close } = await connect((dial) => (dial % 2 ? 401 : 503));
    transport.start();
    await until(async () => relay.dials.length >= 6);
    expect(transport.status).not.toBe('revoked');
    await close();
  });

  it.each([403, 502, 503])('keeps dialing through HTTP %i', async (status) => {
    const { relay, statuses, transport, close } = await connect(() => status);
    transport.start();
    await until(async () => relay.dials.length >= 5);
    expect(statuses).not.toContain('revoked');
    await close();
  });

  it.each([
    ['revoked', 4003],
    ['replaced', 4409],
  ])('%s (%i) holds until the relay accepts the host again', async (standing, code) => {
    const { relay, statuses, transport, close } = await connect(undefined, { slowRetryMs: 10 });
    transport.start();
    await until(async () => transport.status === 'online');

    relay.status = 503;
    statuses.length = 0;
    relay.socket!.close(code);
    await until(async () => relay.dials.length >= 5);
    expect(statuses).toEqual([standing]);
    // A host that was turned away does not try its short-lived credential again.
    expect(relay.dials.slice(1).every((secret) => secret === 'enroll')).toBe(true);

    relay.status = 101;
    await until(async () => transport.status === 'online');
    expect(statuses).toEqual([standing, 'online']);

    relay.status = 503;
    relay.socket!.terminate();
    await until(async () => transport.status === 'unreachable');
    await close();
  });

  it('a revoke of a replaced host is still noticed', async () => {
    const { relay, statuses, transport, close } = await connect(undefined, { slowRetryMs: 10 });
    transport.start();
    await until(async () => transport.status === 'online');
    relay.status = 401;
    relay.socket!.close(4409);
    await until(async () => transport.status === 'revoked');
    await until(async () => relay.dials.length >= 6);
    expect(statuses.slice(2)).toEqual(['replaced', 'revoked']);
    await close();
  });

  it('wake dials again at once when the last dial is stalled', async () => {
    // 0 leaves the dial unanswered.
    const { relay, transport, close } = await connect((dial) => (dial > 1 ? 101 : 0), {
      reconnectInitialMs: 60_000,
      reconnectMaxMs: 60_000,
    });
    transport.start();
    await until(async () => relay.dials.length === 1);
    transport.wake();
    await until(async () => transport.status === 'online');
    await close();
  });

  it('says what the relay answered and what the diagnosis found', async () => {
    const { transport, close } = await connect(() => 503, {
      diagnose: async () => 'network path is OK',
    });
    const details: Array<string | undefined> = [];
    transport.onStatus((status, detail) => {
      if (status === 'unreachable') details.push(detail);
    });
    transport.start();
    await until(async () => details.length >= 2);
    expect(details.slice(0, 2)).toEqual([
      'relay HTTP 503',
      'network path is OK [relay HTTP 503]',
    ]);
    await close();
  });
});

it('moves a corrupt state file aside instead of overwriting it', async () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-state-'));
  fs.writeFileSync(path.join(stateDir, 'host-state.json'), '{"chats": [');
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});

  const engine = new HostEngine({ stateDir, harness: createScriptedHarness() });

  const kept = fs.readdirSync(stateDir).filter((f) => f.startsWith('host-state.json.corrupt-'));
  expect(kept).toHaveLength(1);
  expect(fs.readFileSync(path.join(stateDir, kept[0]), 'utf8')).toBe('{"chats": [');
  expect(logged).toHaveBeenCalledWith(expect.stringContaining('cannot load'));
  logged.mockRestore();
  await engine.dispose();
  fs.rmSync(stateDir, { recursive: true, force: true });
});
