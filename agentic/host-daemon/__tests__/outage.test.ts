import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createRunLogSyncMirror } from '../src/sync-mirror';
import { ConstructiveTunnelTransport } from '../src/tunnel-transport';
import type { HostChatSnapshot, HostWorkspace } from '../src/types';
import { until } from './test-helpers';

const startRefusingRelay = async () => {
  const relay = { status: 401, attempts: 0 };
  const server = http.createServer();
  server.on('upgrade', (_req, socket) => {
    relay.attempts += 1;
    socket.end(`HTTP/1.1 ${relay.status} Nope\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const transport = new ConstructiveTunnelTransport({
    relayUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    databaseId: 'db',
    machineId: 'm',
    enrollmentToken: 'enroll',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'd',
    getFacts: () => ({}) as never,
    reconnectInitialMs: 10,
    reconnectMaxMs: 20,
  });
  const close = async () => {
    await transport.stop();
    await new Promise((resolve) => server.close(resolve));
  };
  return { relay, transport, close };
};

describe('tunnel reconnect', () => {
  it('revokes only when the enrollment token is refused twice', async () => {
    const { relay, transport, close } = await startRefusingRelay();
    transport.start();
    await until(async () => transport.status === 'revoked');
    expect(relay.attempts).toBe(2);
    await close();
  });

  it.each([502, 503])('keeps dialing through HTTP %i', async (status) => {
    const { relay, transport, close } = await startRefusingRelay();
    relay.status = status;
    transport.start();
    await until(async () => relay.attempts >= 5);
    expect(transport.status).not.toBe('revoked');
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

describe('sync mirror retry', () => {
  const workspace = { id: 'ws', name: 'repo', cwd: '/tmp' } as HostWorkspace;
  const snapshot = {
    chat: { id: 'c1', createdAt: 1, updatedAt: 1 },
    messages: [{ id: 'u1', role: 'user', text: 'hi', at: 2 }],
    tools: [],
    pendingApprovals: [],
  } as unknown as HostChatSnapshot;

  it('retries a failed batch without waiting for another chat change', async () => {
    let failures = 3;
    const batches: number[] = [];
    const mirror = createRunLogSyncMirror({
      store: {
        append: async (_runId, entries) => {
          if (failures-- > 0) throw Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' });
          batches.push(entries.length);
          return [];
        },
      },
      retryInitialMs: 5,
      retryMaxMs: 10,
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    await until(async () => batches.length > 0);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(batches).toEqual([2]);
  });

  it('retries a status update that failed after its batch was written', async () => {
    const statuses: string[] = [];
    let failures = 1;
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (!patch.status) return;
          if (failures-- > 0) throw new Error('ECONNRESET');
          statuses.push(patch.status);
        },
      } as never,
      retryInitialMs: 5,
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    await until(async () => statuses.length > 0);
    expect(statuses).toEqual(['idle']);
  });
});
