import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { decodeTunnelFrame, encodeTunnelFrame } from '@constructive-db/machine-protocol';
import { WebSocketServer } from 'ws';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { ConstructiveTunnelTransport } from '../src/tunnel-transport';
import type { HostFacts } from '../src/types';

function startFactsRelay() {
  const receivedFacts: HostFacts[] = [];
  const waiters: Array<() => void> = [];
  const server = http.createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws) => {
    ws.send(
      encodeTunnelFrame({
        type: 'enrolled',
        machineId: 'machine-1',
        principalId: 'user-1',
        credential: 'cnc_lane_v1_test',
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    ws.on('message', (raw) => {
      const frame = decodeTunnelFrame(raw.toString());
      if (frame.type === 'host_facts') {
        receivedFacts.push(frame.facts);
        while (waiters.length > 0) waiters.shift()?.();
      }
    });
  });

  return {
    receivedFacts,
    async waitForFactsCount(count: number, timeoutMs = 2_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (receivedFacts.length < count) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new Error(
            `Timed out waiting for ${count} host_facts frames (got ${receivedFacts.length})`,
          );
        }
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.min(50, remaining));
          waiters.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    },
    async listen(): Promise<string> {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;
      return `http://127.0.0.1:${port}`;
    },
    async close(): Promise<void> {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('tunnel uses the configured DNS lookup and retries after a lookup failure', async () => {
  const relay = startFactsRelay();
  const relayUrl = new URL(await relay.listen());
  relayUrl.hostname = 'relay.invalid';
  const hostnames: string[] = [];
  const transport = new ConstructiveTunnelTransport({
    relayUrl: relayUrl.href,
    databaseId: 'db-1',
    machineId: 'machine-1',
    enrollmentToken: 'enroll-1',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'tok',
    reconnectInitialMs: 10,
    reconnectMaxMs: 20,
    lookup(hostname, opts, callback) {
      hostnames.push(hostname);
      if (hostnames.length === 1) {
        callback(Object.assign(new Error('lookup failed'), { code: 'EAI_AGAIN' }), '');
      } else if (opts.all) {
        callback(null, [{ address: '127.0.0.1', family: 4 }]);
      } else {
        callback(null, '127.0.0.1', 4);
      }
    },
    getFacts: () => ({
      hostname: 'test-host',
      platform: 'linux',
      arch: 'x64',
      version: '0.5.0',
      kind: 'headless',
      workspaces: [],
      capabilities: [],
    }),
  });

  try {
    transport.start();
    await relay.waitForFactsCount(1);
    assert.deepEqual(hostnames, ['relay.invalid', 'relay.invalid']);
  } finally {
    await transport.stop();
    await relay.close();
  }
});

test('wake() re-reads fresh facts via getFacts() instead of re-sending stale lastFacts', async () => {
  const relay = startFactsRelay();
  const relayUrl = await relay.listen();

  let workspaces = [{ id: 'ws-1', name: 'Alpha', cwd: '/repo/alpha' }];
  const transport = new ConstructiveTunnelTransport({
    relayUrl,
    databaseId: 'db-1',
    machineId: 'machine-1',
    enrollmentToken: 'enroll-1',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'tok',
    getFacts: () => ({
      hostname: 'test-mac',
      platform: 'darwin',
      arch: 'arm64',
      version: '0.2.0',
      kind: 'desktop',
      workspaces: [...workspaces],
      capabilities: ['agent'],
    }),
  });

  try {
    transport.start();
    await relay.waitForFactsCount(1);
    assert.deepEqual(
      relay.receivedFacts[0].workspaces.map((w) => w.id),
      ['ws-1'],
    );

    // Mutate underlying workspaces without calling updateFacts(); wake() must pull fresh facts.
    workspaces = [
      { id: 'ws-1', name: 'Alpha', cwd: '/repo/alpha' },
      { id: 'ws-2', name: 'Beta', cwd: '/repo/beta' },
    ];
    transport.wake();
    await relay.waitForFactsCount(2);
    assert.deepEqual(
      relay.receivedFacts[1].workspaces.map((w) => w.id),
      ['ws-1', 'ws-2'],
    );
  } finally {
    await transport.stop();
    await relay.close();
  }
});

test('HostEngine onFactsChanged wired to transport.updateFacts publishes workspace add and remove', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-facts-'));
  const repoA = path.join(tmpDir, 'repo-a');
  const repoB = path.join(tmpDir, 'repo-b');
  fs.mkdirSync(repoA);
  fs.mkdirSync(repoB);

  const relay = startFactsRelay();
  const relayUrl = await relay.listen();

  let transport: ConstructiveTunnelTransport | null = null;
  const engine = new HostEngine({
    hostId: 'machine-1',
    kind: 'headless',
    harness: createScriptedHarness(),
    initialWorkspaces: [{ id: 'ws-a', name: 'repo-a', cwd: repoA }],
    onFactsChanged: (facts) => {
      transport?.updateFacts(facts);
    },
  });

  const tunnel = new ConstructiveTunnelTransport({
    relayUrl,
    databaseId: 'db-1',
    machineId: 'machine-1',
    enrollmentToken: 'enroll-1',
    daemonBaseUrl: 'http://127.0.0.1:1',
    daemonToken: 'tok',
    getFacts: () => engine.getFacts(),
  });
  transport = tunnel;

  try {
    tunnel.start();
    await relay.waitForFactsCount(1);
    assert.deepEqual(
      relay.receivedFacts[0].workspaces.map((w) => w.name),
      ['repo-a'],
    );

    const added = await engine.addWorkspace({ name: 'repo-b', cwd: repoB });
    await relay.waitForFactsCount(2);
    assert.deepEqual(relay.receivedFacts[1].workspaces.map((w) => w.name).sort(), [
      'repo-a',
      'repo-b',
    ]);

    await engine.removeWorkspace(added.id);
    await relay.waitForFactsCount(3);
    assert.deepEqual(
      relay.receivedFacts[2].workspaces.map((w) => w.name),
      ['repo-a'],
    );
  } finally {
    await tunnel.stop();
    await engine.dispose();
    await relay.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
