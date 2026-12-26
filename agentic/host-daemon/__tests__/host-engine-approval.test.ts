import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { PermissionMode } from '../src/contracts';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  DriverSessionOptions,
} from '../src/drivers';
import {
  createDriverHostHarness,
  createScriptedHarness,
  type HarnessTurnCallbacks,
} from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createRunLogSyncMirror } from '../src/sync-mirror';
import type { HostApprovalDecision } from '../src/types';
import { until } from './test-helpers';

// The ask pi-harness sends: pi's `confirm(title, message)` carries no tool call id.
const SHELL_ASK = { tool: 'confirm', title: 'Allow shell command?', message: 'echo deny-me' };

test('the live approval path mirrors waiting before a decision and running after it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-approval-mirror-'));
  const updateRun = jest.fn(async (_id: string, _patch: { status?: string }) => {});
  const mirror = createRunLogSyncMirror({
    gql: {
      listRuns: async () => [],
      createRun: async () => ({ id: 'run-1' }),
      appendEvent: async () => {},
      listEvents: async () => [],
      updateRun,
    } as never,
  });
  const engine = new HostEngine({
    defaultPermissionMode: 'ask',
    hostId: 'h1',
    kind: 'headless',
    harness: createScriptedHarness(async ({ callbacks }) => {
      await callbacks.requestApproval(SHELL_ASK);
      return { finalText: 'done' };
    }),
    mirror,
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  try {
    const chat = await engine.createChat({ workspaceId: 'ws' });
    await engine.prompt(chat.id, { text: 'go' });
    const [ask] = await until(async () => {
      const asks = await engine.listApprovals(chat.id);
      return asks.length > 0 && asks;
    });
    await mirror.flush(chat.id);
    expect(updateRun).toHaveBeenLastCalledWith('run-1', {
      status: 'waiting', statusReason: 'approval', statusNote: 'Waiting for tool approval',
    });
    await engine.resolveApproval(ask.id, 'allow');
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    await mirror.flush(chat.id);
    const statuses = updateRun.mock.calls.flatMap(([, patch]) => patch.status ? [patch.status] : []);
    expect(statuses.slice(-3)).toEqual(['waiting', 'running', 'idle']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

async function runTurn(
  script: (callbacks: HarnessTurnCallbacks) => Promise<void>,
  decision: HostApprovalDecision,
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-approval-'));
  const engine = new HostEngine({
    defaultPermissionMode: 'ask',
    hostId: 'h1',
    kind: 'headless',
    harness: createScriptedHarness(async ({ callbacks }) => {
      await script(callbacks);
      return { finalText: 'done' };
    }),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });
  await engine.prompt(chat.id, { text: 'go' });
  const [ask] = await until(async () => {
    const asks = await engine.listApprovals(chat.id);
    return asks.length > 0 && asks;
  });
  const waiting = (await engine.getChatSnapshot(chat.id))!.tools.map((t) => t.status);
  await engine.resolveApproval(ask.id, decision);
  const snapshot = await until(async () => {
    const next = await engine.getChatSnapshot(chat.id);
    return next?.activeTurnId === null && next;
  });
  return { waiting, tools: snapshot.tools };
}

const oneShellCall = (isError: boolean) => async (callbacks: HarnessTurnCallbacks) => {
  callbacks.onToolStart({ id: 'bash_0', name: 'bash', input: { command: 'echo deny-me' } });
  const answer = await callbacks.requestApproval(SHELL_ASK);
  callbacks.onToolEnd({ id: 'bash_0', output: answer, isError: isError || answer === 'deny' });
};

test('an ask that names no call gates the one running call, and a denial keeps its status', async () => {
  const { waiting, tools } = await runTurn(oneShellCall(false), 'deny');

  assert.deepEqual(waiting, ['waiting_approval']);
  assert.deepEqual(
    tools.map((t) => [t.id, t.status]),
    [['bash_0', 'denied']],
  );
});

test('the same ask, allowed, ends as a finished call', async () => {
  const { tools } = await runTurn(oneShellCall(false), 'allow');

  assert.equal(tools[0].status, 'ok');
});

test('an ask that names no call is left alone when several calls run', async () => {
  const { waiting, tools } = await runTurn(async (callbacks) => {
    callbacks.onToolStart({ id: 'a', name: 'bash', input: {} });
    callbacks.onToolStart({ id: 'b', name: 'bash', input: {} });
    const answer = await callbacks.requestApproval(SHELL_ASK);
    callbacks.onToolEnd({ id: 'a', output: answer, isError: answer === 'deny' });
    callbacks.onToolEnd({ id: 'b', output: answer, isError: answer === 'deny' });
  }, 'deny');

  assert.deepEqual(waiting, ['running', 'running']);
  assert.deepEqual(
    tools.map((t) => t.status),
    ['error', 'error'],
  );
});

async function toolResults(stop: boolean) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-abort-'));
  const engine = new HostEngine({
    defaultPermissionMode: 'ask',
    hostId: 'h1',
    kind: 'headless',
    harness: createScriptedHarness(async ({ callbacks }) => {
      callbacks.onToolStart({ id: 'bash_0', name: 'bash', input: { command: 'echo deny-me' } });
      const answer = await callbacks.requestApproval(SHELL_ASK);
      callbacks.onToolEnd({ id: 'bash_0', output: 'blocked', isError: answer === 'deny' });
      return { finalText: '' };
    }),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });
  await engine.prompt(chat.id, { text: 'go' });
  const [ask] = await until(async () => {
    const asks = await engine.listApprovals(chat.id);
    return asks.length > 0 && asks;
  });
  if (stop) await engine.interrupt(chat.id);
  else await engine.resolveApproval(ask.id, 'deny');
  await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
  return engine.events
    .forChat(chat.id)
    .flatMap(({ payload }) => (payload.kind === 'tool_result' ? [payload] : []));
}

test('a result that ends a stopped turn says the turn was aborted', async () => {
  const results = await toolResults(true);

  assert.equal(results.length, 1);
  assert.equal(results[0].aborted, true);
});

test('a result after a plain denial carries no abort mark', async () => {
  const results = await toolResults(false);

  assert.equal(results.length, 1);
  assert.equal(results[0].aborted, undefined);
});

async function snapshotAfter(
  script: (callbacks: HarnessTurnCallbacks, signal: AbortSignal) => Promise<void>,
  during: (engine: HostEngine, chatId: string, index: number) => Promise<void>,
  prompts = 1,
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-settle-'));
  const engine = new HostEngine({
    defaultPermissionMode: 'ask',
    hostId: 'h1',
    kind: 'headless',
    harness: createScriptedHarness(async ({ callbacks, signal }) => {
      await script(callbacks, signal);
      return { finalText: 'done' };
    }),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });
  for (let i = 0; i < prompts; i++) {
    await engine.prompt(chat.id, { text: `go ${i}` });
    await during(engine, chat.id, i);
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
  }
  return (await engine.getChatSnapshot(chat.id))!;
}

test('a stop settles an allowed call whose end the harness never reports', async () => {
  const snapshot = await snapshotAfter(
    async (callbacks, signal) => {
      callbacks.onToolStart({ id: 'bash_0', name: 'bash', input: {} });
      await callbacks.requestApproval(SHELL_ASK);
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    },
    async (engine, chatId) => {
      const [ask] = await until(async () => {
        const asks = await engine.listApprovals(chatId);
        return asks.length > 0 && asks;
      });
      await engine.resolveApproval(ask.id, 'allow');
      await until(async () => {
        const next = await engine.getChatSnapshot(chatId);
        return next?.tools[0]?.status === 'approved';
      });
      await engine.interrupt(chatId);
    },
  );

  assert.equal(snapshot.tools[0].status, 'aborted');
  assert.notEqual(snapshot.tools[0].endedAt, undefined);
});

test('an ask in a later turn is not pinned on a call an earlier turn left running', async () => {
  let turn = 0;
  const snapshot = await snapshotAfter(
    async (callbacks) => {
      turn += 1;
      if (turn === 1) {
        callbacks.onToolStart({ id: 'stale', name: 'bash', input: {} });
        return;
      }
      await callbacks.requestApproval(SHELL_ASK);
    },
    async (engine, chatId, index) => {
      if (index === 0) return;
      const [ask] = await until(async () => {
        const asks = await engine.listApprovals(chatId);
        return asks.length > 0 && asks;
      });
      const waiting = (await engine.getChatSnapshot(chatId))!.tools.map((t) => t.status);
      assert.equal(waiting.includes('waiting_approval'), false);
      await engine.resolveApproval(ask.id, 'allow');
    },
    2,
  );

  assert.equal(snapshot.tools[0].status, 'error');
});

test('HostEngine passes per-chat permissionMode to driver sessions and forwards live setChatPermissionMode updates', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-driver-perm-'));
  const createdOpts: DriverSessionOptions[] = [];
  const modeUpdates: PermissionMode[] = [];
  let rejectNextModeUpdate = false;

  const caps: AgentDriverCapabilities = {
    steer: true,
    images: false,
    compact: false,
    nativeTools: true,
    mcpBridge: false,
    customApprovalCards: false,
    resumableFromRunLog: false,
    supportsPermissionModes: true,
  };

  const fakeDriver: AgentDriver = {
    id: 'claude',
    name: 'Claude Agent',
    capabilities: caps,
    async probe() {
      return {
        id: 'claude',
        name: 'Claude Agent',
        installed: true,
        authState: 'ready',
        models: [],
      };
    },
    async listModels() {
      return [];
    },
    async createSession(opts) {
      createdOpts.push(opts);
      return {
        id: `sess-${opts.chatId}`,
        harness: 'claude',
        capabilities: caps,
        getExternalSessionRef: () => undefined,
        steer: () => false,
        async setPermissionMode(mode) {
          modeUpdates.push(mode);
          if (rejectNextModeUpdate) {
            rejectNextModeUpdate = false;
            throw new Error('driver rejected mode switch');
          }
        },
        async runTurn() {
          return { finalText: 'ok', stopReason: 'stop' };
        },
        async dispose() {},
      };
    },
  };

  const harness = createDriverHostHarness(fakeDriver, { permissionMode: 'ask' });
  const engine = new HostEngine({
    hostId: 'h-driver-perm',
    kind: 'headless',
    harness,
    enableHeadlessMcp: false,
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
    defaultPermissionMode: 'workspace',
  });

  try {
    // 1. Direct createSession without per-chat permissionMode falls back to daemon-wide opts.permissionMode ('ask').
    const fallbackSession = await harness.createSession({ chatId: 'direct-fallback', cwd: dir });
    assert.equal(createdOpts[0]?.permissionMode, 'ask');
    await fallbackSession.dispose();

    // 2. HostEngine passes chat's explicit permissionMode ('full') into driver.createSession, overriding daemon fallback.
    const chat = await engine.createChat({ workspaceId: 'ws', permissionMode: 'full' });
    await engine.prompt(chat.id, { text: 'hello' });
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    assert.equal(createdOpts[1]?.permissionMode, 'full');

    // 3. Live setChatPermissionMode forwards to active driver session.
    await engine.setChatPermissionMode(chat.id, 'workspace');
    await engine.setChatPermissionMode(chat.id, 'full');
    assert.deepEqual(modeUpdates, ['workspace', 'full']);

    // 4. Driver setPermissionMode rejection is handled safely (mode still updates cleanly in HostEngine).
    rejectNextModeUpdate = true;
    const res = await engine.setChatPermissionMode(chat.id, 'ask');
    assert.deepEqual(res, { permissionMode: 'ask' });
    assert.deepEqual(modeUpdates, ['workspace', 'full', 'ask']);
    assert.equal((await engine.getChatSnapshot(chat.id))?.chat.permissionMode, 'ask');
  } finally {
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
