import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { createScriptedHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createRunLogSyncMirror } from '../src/sync-mirror';
import { type ConstructiveTunnelConfig, ConstructiveTunnelTransport } from '../src/tunnel-transport';
import type { HostChatSnapshot, HostWorkspace } from '../src/types';
import { until } from './test-helpers';

const startRefusingRelay = async (
  answer?: (attempt: number) => number,
  options: Partial<ConstructiveTunnelConfig> = {},
) => {
  const relay = { status: 401, attempts: 0 };
  const server = http.createServer();
  server.on('upgrade', (_req, socket) => {
    relay.attempts += 1;
    const status = answer ? answer(relay.attempts) : relay.status;
    socket.end(`HTTP/1.1 ${status} Nope\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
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
    ...options,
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

  it('counts only consecutive refusals toward revocation', async () => {
    const { relay, transport, close } = await startRefusingRelay((attempt) => (attempt % 2 ? 401 : 503));
    transport.start();
    await until(async () => relay.attempts >= 6);
    expect(transport.status).not.toBe('revoked');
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

  it('says what the relay answered and what the diagnosis found', async () => {
    const { transport, close } = await startRefusingRelay(() => 503, {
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

  const gqlMirror = (updateStatus: (status: string) => Promise<void>) =>
    createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (patch.status) await updateStatus(patch.status);
        },
      } as never,
      retryInitialMs: 2,
      retryMaxMs: 2,
    });
  const running = { ...snapshot, activeTurnId: 't1' } as HostChatSnapshot;
  const finished = {
    ...snapshot,
    messages: [...snapshot.messages, { id: 'a1', role: 'assistant', text: 'done', at: 3 }],
  } as HostChatSnapshot;

  it('mirrors approval waiting details and resumes without a new transcript entry', async () => {
    const updateRun = jest.fn(async () => {});
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async () => {},
        listEvents: async () => [],
        updateRun,
      } as never,
    });
    await mirror.onSnapshotChanged({
      ...running,
      pendingApprovals: [{ id: 'approval-1', chatId: running.chat.id, tool: 'tool',
        title: 'Approve tool', message: 'Approve this tool call', createdAt: 1 }],
    }, workspace);
    expect(updateRun).toHaveBeenLastCalledWith('run-1', {
      status: 'waiting', statusReason: 'approval', statusNote: 'Waiting for tool approval',
    });
    await mirror.onSnapshotChanged(running, workspace);
    expect(updateRun).toHaveBeenLastCalledWith('run-1', { status: 'running' });
  });

  it('does not let a retry of a running snapshot overwrite the queued completion', async () => {
    const statuses: string[] = [];
    let calls = 0;
    let idleFailed = false;
    const mirror = gqlMirror(async (status) => {
      calls += 1;
      if (calls === 1) throw new Error('ECONNRESET');
      if (status === 'idle' && !idleFailed) {
        idleFailed = true;
        throw new Error('ECONNRESET');
      }
      // Hold the chat's queue long enough for the retry timer to fire behind it.
      await new Promise((resolve) => setTimeout(resolve, 30));
      statuses.push(status);
    });

    await mirror.onSnapshotChanged(running, workspace);
    const second = mirror.onSnapshotChanged(running, workspace);
    const done = mirror.onSnapshotChanged(finished, workspace);
    await Promise.all([second, done]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await mirror.flush();

    expect(statuses[statuses.length - 1]).toBe('idle');
  });

  it('writes the completion when a running write was applied but its response lost', async () => {
    let server = '';
    let lose = false;
    const mirror = gqlMirror(async (status) => {
      server = status;
      if (lose) {
        lose = false;
        throw new Error('ECONNRESET');
      }
    });

    await mirror.onSnapshotChanged(snapshot, workspace);
    lose = true;
    const more = {
      ...running,
      messages: [...snapshot.messages, { id: 'u2', role: 'user', text: 'again', at: 4 }],
    } as HostChatSnapshot;
    void mirror.onSnapshotChanged(more, workspace);
    await mirror.onSnapshotChanged({ ...more, activeTurnId: undefined }, workspace);
    await mirror.flush();

    expect(server).toBe('idle');
  });

  it('does not let a retry overtake snapshots queued behind it', async () => {
    const statuses: string[] = [];
    const events: string[] = [];
    let calls = 0;
    let release: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const mirror = createRunLogSyncMirror({
      gql: {
        listRuns: async () => [],
        createRun: async () => ({ id: 'run-1' }),
        appendEvent: async (event: unknown) => {
          events.push(JSON.stringify(event));
        },
        listEvents: async () => [],
        updateRun: async (_id: string, patch: { status?: string }) => {
          if (!patch.status) return;
          calls += 1;
          if (calls === 1) throw new Error('ECONNRESET');
          if (calls === 2) await held;
          statuses.push(patch.status);
        },
      } as never,
      retryInitialMs: 2,
      retryMaxMs: 2,
    });
    const approval = {
      ...running,
      pendingApprovals: [{ id: 'p1', toolName: 'bash', input: {}, createdAt: 2 }],
    } as unknown as HostChatSnapshot;

    await mirror.onSnapshotChanged(running, workspace);
    void mirror.onSnapshotChanged(running, workspace);
    // The timer fires while that write is held, so the retry queues ahead of these.
    await new Promise((resolve) => setTimeout(resolve, 30));
    void mirror.onSnapshotChanged(approval, workspace);
    const done = mirror.onSnapshotChanged(finished, workspace);
    release();
    await done;
    await mirror.flush();

    expect(statuses).toEqual(['running', 'waiting', 'idle']);
    const asked = events.findIndex((event) => event.includes('p1'));
    const answered = events.findIndex((event) => event.includes('"done"'));
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(answered).toBeGreaterThan(asked);
  });
});
