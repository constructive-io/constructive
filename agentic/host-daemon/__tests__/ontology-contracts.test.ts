import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { HostApprovalGate } from '../src/approval-gate.js';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  DriverSessionOptions,
} from '../src/drivers/index.js';
import { HostEventLog } from '../src/event-log.js';
import { createDriverHostHarness, createScriptedHarness } from '../src/harness.js';
import { HostEngine } from '../src/host-engine.js';
import { startHostHttpServer } from '../src/http-server.js';
import type { HostApprovalResolveResult, HostController } from '../src/types.js';
import { until } from './test-helpers';

test('HostApprovalGate.decide returns typed ApprovalRefusalCode and priorDecision alongside legacy reason', async () => {
  const events = new HostEventLog();
  const gate = new HostApprovalGate(events);

  // not_found
  const missing = gate.decide('apr-missing', 'allow');
  assert.deepEqual(missing, { resolved: false, code: 'not_found', reason: 'not_found' });

  // input_mismatch + already_resolved + priorDecision
  const p1 = gate.request({
    id: 'apr-bash',
    chatId: 'c1',
    toolCallId: 'tc-1',
    tool: 'bash',
    title: 'Run shell',
    message: 'Allow echo hi?',
    input: { command: 'echo hi' },
  });
  const mismatch = gate.decide('apr-bash', 'allow', {
    expectedInput: { command: 'rm -rf /' },
  });
  assert.equal(mismatch.resolved, false);
  if (!mismatch.resolved) {
    assert.equal(mismatch.code, 'input_mismatch');
    assert.equal(mismatch.reason, 'input_mismatch');
  }

  const ok = gate.decide('apr-bash', 'allow_always', { resolvedBy: 'phone-1' });
  assert.deepEqual(ok, { resolved: true });
  assert.equal(await p1, 'allow_always');

  const dup = gate.decide('apr-bash', 'deny', { resolvedBy: 'desktop-2' });
  assert.equal(dup.resolved, false);
  if (!dup.resolved) {
    assert.equal(dup.code, 'already_resolved');
    assert.equal(dup.priorDecision, 'allow_always');
    assert.equal(dup.reason, 'already_resolved:allow_always');
  }

  // desktop_only
  const p2 = gate.request({
    id: 'apr-plan',
    chatId: 'c1',
    toolCallId: 'tc-2',
    tool: 'plan_app',
    title: 'Approve plan',
    message: 'Approve app build?',
    desktopOnly: true,
  });
  const remoteRefusal = gate.decide('apr-plan', 'allow', { isRemote: true });
  assert.equal(remoteRefusal.resolved, false);
  if (!remoteRefusal.resolved) {
    assert.equal(remoteRefusal.code, 'desktop_only');
    assert.match(remoteRefusal.reason, /^desktop_only:/);
  }
  // Cancelled via denyForChat
  gate.denyForChat('c1', 'interrupted');
  assert.equal(await p2, 'deny');
  const cancelled = gate.decide('apr-plan', 'allow');
  assert.equal(cancelled.resolved, false);
  if (!cancelled.resolved) {
    assert.equal(cancelled.code, 'cancelled');
    assert.equal(cancelled.reason, 'cancelled:interrupted');
  }

  // epoch_mismatch (hold opened in epoch 1, then bumpEpoch advances to 2)
  const p3 = gate.request({
    id: 'apr-stale',
    chatId: 'c2',
    tool: 'bash',
    title: 'Stale',
    message: 'Run stale?',
  });
  gate.bumpEpoch('restart');
  assert.equal(await p3, 'deny');
  const stale = gate.decide('apr-stale', 'allow');
  assert.equal(stale.resolved, false);
  if (!stale.resolved) {
    assert.equal(stale.code, 'epoch_mismatch');
    assert.equal(stale.reason, 'epoch_mismatch');
  }
});

test('HTTP /approvals/:id maps status strictly by refusal code (not reason substring) and includes code + priorDecision', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-http-refusal-'));
  const engine = new HostEngine({
    hostId: 'h-http',
    kind: 'headless',
    harness: createScriptedHarness(),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });

  let nextResult: HostApprovalResolveResult = {
    resolved: false,
    code: 'already_resolved',
    priorDecision: 'allow',
    reason: 'already answered on desktop',
  };

  const controller: HostController = {
    ...engine,
    events: engine.events,
    getOverview: () => engine.getOverview(),
    getFacts: () => engine.getFacts(),
    listWorkspaces: () => engine.listWorkspaces(),
    addWorkspace: (input) => engine.addWorkspace(input),
    removeWorkspace: (id) => engine.removeWorkspace(id),
    listChats: (wsId) => engine.listChats(wsId),
    createChat: (input) => engine.createChat(input),
    renameChat: (id, title) => engine.renameChat(id, title),
    deleteChat: (id) => engine.deleteChat(id),
    getChatSnapshot: (id) => engine.getChatSnapshot(id),
    prompt: (id, input) => engine.prompt(id, input),
    steer: (id, text) => engine.steer(id, text),
    interrupt: (id) => engine.interrupt(id),
    listApprovals: (chatId) => engine.listApprovals(chatId),
    resolveApproval: async () => nextResult,
    listModels: () => engine.listModels(),
    setModel: (chatId, provider, id, harness) => engine.setModel(chatId, provider, id, harness),
    setThinkingLevel: (chatId, level) => engine.setThinkingLevel(chatId, level),
    getDefaultPermissionMode: () => engine.getDefaultPermissionMode(),
    setDefaultPermissionMode: (mode) => engine.setDefaultPermissionMode(mode),
    setChatPermissionMode: (chatId, mode) => engine.setChatPermissionMode(chatId, mode),
    fsList: (wsId, rel) => engine.fsList(wsId, rel),
    fsRead: (wsId, rel, max) => engine.fsRead(wsId, rel, max),
    fsWrite: (wsId, rel, content) => engine.fsWrite(wsId, rel, content),
    fsSearch: (wsId, q, limit) => engine.fsSearch(wsId, q, limit),
    gitStatus: (wsId) => engine.gitStatus(wsId),
    gitDiff: (wsId, rel, staged) => engine.gitDiff(wsId, rel, staged),
    gitStage: (wsId, paths) => engine.gitStage(wsId, paths),
    gitUnstage: (wsId, paths) => engine.gitUnstage(wsId, paths),
    gitCommit: (wsId, msg) => engine.gitCommit(wsId, msg),
    gitLog: (wsId, limit) => engine.gitLog(wsId, limit),
  };

  const server = await startHostHttpServer({ controller, authorizeRemoteClient: () => true });
  try {
    // 1. Reason contains the word "desktop", but code is `already_resolved` -> MUST be 409, NOT 403!
    const res1 = await fetch(`${server.baseUrl}/approvals/apr-1`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ decision: 'allow' }),
    });
    assert.equal(res1.status, 409);
    const body1 = (await res1.json()) as Record<string, unknown>;
    assert.equal(body1.resolved, false);
    assert.equal(body1.code, 'already_resolved');
    assert.equal(body1.priorDecision, 'allow');
    assert.equal(body1.reason, 'already answered on desktop');

    // 2. Reason omits the word "desktop", but code is `desktop_only` -> MUST be 403!
    nextResult = {
      resolved: false,
      code: 'desktop_only',
      reason: 'local host confirmation required',
    };
    const res2 = await fetch(`${server.baseUrl}/approvals/apr-2`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
        'x-constructive-remote': '1',
      },
      body: JSON.stringify({ decision: 'allow' }),
    });
    assert.equal(res2.status, 403);
    const body2 = (await res2.json()) as Record<string, unknown>;
    assert.equal(body2.resolved, false);
    assert.equal(body2.code, 'desktop_only');
    assert.equal(body2.reason, 'local host confirmation required');

    // 3. Legacy fallback (code === undefined) with 'desktop' in reason -> MUST still return 403!
    nextResult = {
      resolved: false,
      reason: 'This approval requires Constructive Desktop on the host machine.',
    };
    const res3 = await fetch(`${server.baseUrl}/approvals/apr-3`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
        'x-constructive-remote': '1',
      },
      body: JSON.stringify({ decision: 'allow' }),
    });
    assert.equal(res3.status, 403);
    const body3 = (await res3.json()) as Record<string, unknown>;
    assert.equal(body3.resolved, false);
    assert.equal(body3.code, undefined);
    assert.equal(body3.reason, 'This approval requires Constructive Desktop on the host machine.');

    // 4. Legacy fallback (code === undefined) without 'desktop' in reason -> 409!
    nextResult = {
      resolved: false,
      reason: 'already resolved',
    };
    const res4 = await fetch(`${server.baseUrl}/approvals/apr-4`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ decision: 'allow' }),
    });
    assert.equal(res4.status, 409);
  } finally {
    await server.close();
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine + HTTP /prompt echo clientMessageId and emit startedAt, workedMs, and stopReason on turn_end', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-prompt-meta-'));
  let failNext = false;
  const engine = new HostEngine({
    hostId: 'h-meta',
    kind: 'headless',
    harness: createScriptedHarness(async ({ prompt }) => {
      if (failNext) {
        failNext = false;
        throw new Error('simulated provider error');
      }
      await new Promise((r) => setTimeout(r, 15));
      return { finalText: `reply:${prompt}`, stopReason: 'stop' };
    }),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const server = await startHostHttpServer({ controller: engine });

  try {
    const chat = await engine.createChat({ workspaceId: 'ws', title: 'Meta test' });

    const res = await fetch(`${server.baseUrl}/chats/${chat.id}/prompt`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        text: 'hello world',
        clientMessageId: 'client-msg-abc-123',
      }),
    });
    assert.equal(res.status, 202);
    const { turnId } = (await res.json()) as { turnId: string; steered: boolean };

    const snap = await until(async () => {
      const s = await engine.getChatSnapshot(chat.id);
      return s?.activeTurnId === null && s.messages.length >= 2 ? s : false;
    });

    assert.equal(snap.messages[0].role, 'user');
    assert.equal(snap.messages[0].clientMessageId, 'client-msg-abc-123');

    const chatEvents = engine.events.forChat(chat.id);
    const userEvent = chatEvents.find((e) => e.payload.kind === 'user_message');
    assert.ok(userEvent && userEvent.payload.kind === 'user_message');
    assert.equal(userEvent.payload.message.clientMessageId, 'client-msg-abc-123');

    const turnEnd = chatEvents.find(
      (e) => e.payload.kind === 'turn_end' && e.payload.turnId === turnId,
    );
    assert.ok(turnEnd && turnEnd.payload.kind === 'turn_end');
    assert.equal(turnEnd.payload.ok, true);
    assert.equal(typeof turnEnd.payload.startedAt, 'number');
    assert.equal(typeof turnEnd.payload.workedMs, 'number');
    assert.ok((turnEnd.payload.workedMs ?? -1) >= 0);
    assert.equal(turnEnd.payload.stopReason, 'stop');

    // Error turn emits stopReason: 'error'
    failNext = true;
    const { turnId: errTurnId } = await engine.prompt(chat.id, {
      text: 'trigger error',
      clientMessageId: 'client-msg-err-456',
    });
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    const errTurnEnd = engine.events
      .forChat(chat.id)
      .find((e) => e.payload.kind === 'turn_end' && e.payload.turnId === errTurnId);
    assert.ok(errTurnEnd && errTurnEnd.payload.kind === 'turn_end');
    assert.equal(errTurnEnd.payload.ok, false);
    assert.equal(errTurnEnd.payload.stopReason, 'error');
    assert.equal(typeof errTurnEnd.payload.workedMs, 'number');
  } finally {
    await server.close();
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine.setModel + HTTP /model accept explicit harness without harness: prefix smuggling and trigger clean handoff', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-explicit-harness-'));
  const caps: AgentDriverCapabilities = {
    steer: true,
    images: false,
    compact: false,
    nativeTools: true,
    mcpBridge: false,
    customApprovalCards: false,
    resumableFromRunLog: true,
    supportsPermissionModes: true,
  };

  function makeStubDriver(id: 'claude' | 'codex') {
    const created: DriverSessionOptions[] = [];
    const disposed: string[] = [];
    const driver: AgentDriver = {
      id,
      name: id === 'claude' ? 'Claude Agent' : 'Codex',
      capabilities: caps,
      async probe() {
        return { id, name: this.name, installed: true, authState: 'ready', models: [] };
      },
      async listModels() {
        return [];
      },
      async createSession(opts) {
        created.push(opts);
        return {
          id: `${id}-${opts.chatId}`,
          harness: id,
          capabilities: caps,
          getExternalSessionRef: () => ({ harness: id, sessionId: `${id}-ext-1` }),
          steer: () => false,
          async runTurn({ prompt }) {
            return { finalText: `[${id}] ${prompt}`, stopReason: 'stop' };
          },
          async dispose() {
            disposed.push(opts.chatId);
          },
        };
      },
    };
    return { driver, created, disposed };
  }

  const claude = makeStubDriver('claude');
  const codex = makeStubDriver('codex');

  const engine = new HostEngine({
    hostId: 'h-explicit',
    kind: 'headless',
    harness: createDriverHostHarness(claude.driver),
    harnesses: {
      claude: createDriverHostHarness(claude.driver),
      codex: createDriverHostHarness(codex.driver),
    },
    enableHeadlessMcp: false,
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });
  const server = await startHostHttpServer({ controller: engine });

  try {
    const chat = await engine.createChat({ workspaceId: 'ws', title: 'Harness switch' });
    await engine.prompt(chat.id, { text: 'first turn on claude' });
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    assert.equal((await engine.getChatSnapshot(chat.id))?.chat.harness, 'claude');

    // Switch via HTTP with bare vendor provider ('openai') + explicit `harness: 'codex'` (no 'harness:' prefix!)
    const res = await fetch(`${server.baseUrl}/chats/${chat.id}/model`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${server.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ provider: 'openai', id: 'gpt-6-luna', harness: 'codex' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(claude.disposed, [chat.id]);

    await engine.prompt(chat.id, { text: 'second turn on codex' });
    await until(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);

    assert.equal(codex.created.length, 1);
    assert.equal(codex.created[0].handoff?.fromHarness, 'claude');
    const snap = (await engine.getChatSnapshot(chat.id))!;
    assert.equal(snap.chat.harness, 'codex');
    assert.equal(snap.chat.model?.provider, 'openai');
    assert.equal(snap.chat.model?.id, 'gpt-6-luna');
    assert.equal(snap.chat.externalSession?.harness, 'codex');
  } finally {
    await server.close();
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine.setModel guards active-turn cross-harness model leak and preserves handoff across restarts', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-cross-harness-safety-'));
  const stateDir = path.join(dir, 'state');
  const caps: AgentDriverCapabilities = {
    steer: true,
    images: false,
    compact: false,
    nativeTools: true,
    mcpBridge: false,
    customApprovalCards: false,
    resumableFromRunLog: true,
    supportsPermissionModes: true,
  };

  let releaseClaudeTurn: (() => void) | null = null;
  let claudeTurnStartedResolve: (() => void) | null = null;
  const claudeTurnStarted = new Promise<void>((resolve) => {
    claudeTurnStartedResolve = resolve;
  });

  function makeDriver(id: 'claude' | 'codex', blockFirstTurn = false) {
    const created: DriverSessionOptions[] = [];
    const setModelCalls: Array<{ provider: string; id: string }> = [];
    let turnCount = 0;
    const driver: AgentDriver = {
      id,
      name: id === 'claude' ? 'Claude Agent' : 'Codex',
      capabilities: caps,
      async probe() {
        return { id, name: this.name, installed: true, authState: 'ready', models: [] };
      },
      async listModels() {
        return [];
      },
      async createSession(opts) {
        created.push(opts);
        return {
          id: `${id}-${opts.chatId}-${created.length}`,
          harness: id,
          capabilities: caps,
          getExternalSessionRef: () => ({ harness: id, sessionId: `${id}-ext-${created.length}` }),
          steer: () => false,
          async setModel(provider: string, modelId: string) {
            setModelCalls.push({ provider, id: modelId });
          },
          async runTurn({ prompt }) {
            turnCount += 1;
            if (blockFirstTurn && turnCount === 1) {
              claudeTurnStartedResolve?.();
              await new Promise<void>((resolve) => {
                releaseClaudeTurn = resolve;
              });
            }
            return { finalText: `[${id}] ${prompt}`, stopReason: 'stop' };
          },
          async dispose() {},
        };
      },
    };
    return { driver, created, setModelCalls };
  }

  // Part 1: Active-turn cross-harness setModel must NOT forward Codex model ID into live Claude session.
  const claude1 = makeDriver('claude', true);
  const codex1 = makeDriver('codex');
  const engine1 = new HostEngine({
    hostId: 'h-cross',
    kind: 'headless',
    stateDir,
    harness: createDriverHostHarness(claude1.driver),
    harnesses: {
      claude: createDriverHostHarness(claude1.driver),
      codex: createDriverHostHarness(codex1.driver),
    },
    enableHeadlessMcp: false,
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });

  try {
    const chat = await engine1.createChat({ workspaceId: 'ws', title: 'Active switch' });
    await engine1.prompt(chat.id, { text: 'turn 1 on claude' });
    await claudeTurnStarted;

    // While Claude turn is active, switch to Codex model:
    await engine1.setModel(chat.id, 'openai', 'gpt-6-codex', 'codex');
    assert.deepEqual(claude1.setModelCalls, []);
    const midSnap = (await engine1.getChatSnapshot(chat.id))!;
    assert.equal(midSnap.chat.harness, 'codex');
    assert.equal(midSnap.chat.externalSession, undefined);

    // Release active Claude turn; summary stays on codex with no stale claude externalSession.
    releaseClaudeTurn?.();
    await until(async () => (await engine1.getChatSnapshot(chat.id))?.activeTurnId === null);
    const afterTurn1 = (await engine1.getChatSnapshot(chat.id))!;
    assert.equal(afterTurn1.chat.harness, 'codex');
    assert.equal(afterTurn1.chat.externalSession, undefined);

    // Part 2: Restart daemon BEFORE the next prompt runs on Codex.
    await engine1.dispose();

    const claude2 = makeDriver('claude');
    const codex2 = makeDriver('codex');
    const engine2 = new HostEngine({
      hostId: 'h-cross',
      kind: 'headless',
      stateDir,
      harness: createDriverHostHarness(claude2.driver),
      harnesses: {
        claude: createDriverHostHarness(claude2.driver),
        codex: createDriverHostHarness(codex2.driver),
      },
      enableHeadlessMcp: false,
    });
    try {
      const reloadedSnap = (await engine2.getChatSnapshot(chat.id))!;
      assert.equal(reloadedSnap.chat.harness, 'codex');
      assert.equal(reloadedSnap.chat.externalSession, undefined);

      // Next prompt after restart MUST still trigger transcript handoff from claude -> codex!
      await engine2.prompt(chat.id, { text: 'turn 2 after restart on codex' });
      await until(async () => (await engine2.getChatSnapshot(chat.id))?.activeTurnId === null);
      assert.equal(codex2.created.length, 1);
      assert.equal(codex2.created[0].resumeRef, undefined);
      assert.equal(codex2.created[0].handoff?.fromHarness, 'claude');

      // Also verify setHarness clears externalSession immediately and preserves handoff across restart.
      await engine2.setHarness(chat.id, 'claude');
      const afterSetHarness = (await engine2.getChatSnapshot(chat.id))!;
      assert.equal(afterSetHarness.chat.harness, 'claude');
      assert.equal(afterSetHarness.chat.externalSession, undefined);
      await engine2.dispose();

      const claude3 = makeDriver('claude');
      const codex3 = makeDriver('codex');
      const engine3 = new HostEngine({
        hostId: 'h-cross',
        kind: 'headless',
        stateDir,
        harness: createDriverHostHarness(claude3.driver),
        harnesses: {
          claude: createDriverHostHarness(claude3.driver),
          codex: createDriverHostHarness(codex3.driver),
        },
        enableHeadlessMcp: false,
      });
      try {
        await engine3.prompt(chat.id, { text: 'turn 3 back on claude' });
        await until(async () => (await engine3.getChatSnapshot(chat.id))?.activeTurnId === null);
        assert.equal(claude3.created.length, 1);
        assert.equal(claude3.created[0].handoff?.fromHarness, 'codex');
      } finally {
        await engine3.dispose();
      }
    } finally {
      await engine2.dispose();
    }
  } finally {
    await engine1.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('HostEngine gates auto-titling on titleSource === default and never overwrites user-renamed "New chat"', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-title-source-'));
  const stateDir = path.join(dir, 'state');
  const engine = new HostEngine({
    hostId: 'h-title',
    kind: 'headless',
    stateDir,
    harness: createScriptedHarness(async ({ prompt }) => ({
      finalText: `ok:${prompt}`,
      stopReason: 'stop',
    })),
    initialWorkspaces: [{ id: 'ws', name: 'demo', cwd: dir }],
  });

  try {
    // 1. Default untitled chat auto-titles on its first prompt, then stays locked to 'generated'.
    const autoChat = await engine.createChat({ workspaceId: 'ws' });
    assert.equal(autoChat.title, 'New chat');
    await engine.prompt(autoChat.id, { text: 'New chat' });
    await until(async () => (await engine.getChatSnapshot(autoChat.id))?.activeTurnId === null);
    assert.equal((await engine.getChatSnapshot(autoChat.id))?.chat.title, 'New chat');
    // Second prompt must NOT overwrite the already-generated title even though it reads 'New chat'.
    await engine.prompt(autoChat.id, { text: 'Second prompt should not retitle' });
    await until(
      async () =>
        (await engine.getChatSnapshot(autoChat.id))?.activeTurnId === null &&
        ((await engine.getChatSnapshot(autoChat.id))?.messages.length ?? 0) >= 4,
    );
    assert.equal((await engine.getChatSnapshot(autoChat.id))?.chat.title, 'New chat');

    // 2. Chat created with an explicit title of 'New chat' is owned by the user and never auto-titled.
    const explicitChat = await engine.createChat({ workspaceId: 'ws', title: 'New chat' });
    await engine.prompt(explicitChat.id, { text: 'Deploy production cluster' });
    await until(
      async () =>
        (await engine.getChatSnapshot(explicitChat.id))?.activeTurnId === null &&
        ((await engine.getChatSnapshot(explicitChat.id))?.messages.length ?? 0) >= 2,
    );
    assert.equal((await engine.getChatSnapshot(explicitChat.id))?.chat.title, 'New chat');

    // 3. Default chat renamed by user to 'New chat' must NOT be overwritten, even after stateDir reload.
    const renamedChat = await engine.createChat({ workspaceId: 'ws' });
    await engine.renameChat(renamedChat.id, 'New chat');

    await engine.dispose();

    const reloaded = new HostEngine({
      hostId: 'h-title',
      kind: 'headless',
      stateDir,
      harness: createScriptedHarness(async ({ prompt }) => ({
        finalText: `ok:${prompt}`,
        stopReason: 'stop',
      })),
    });
    try {
      await reloaded.prompt(renamedChat.id, { text: 'First prompt after rename' });
      await until(
        async () =>
          (await reloaded.getChatSnapshot(renamedChat.id))?.activeTurnId === null &&
          ((await reloaded.getChatSnapshot(renamedChat.id))?.messages.length ?? 0) >= 2,
      );
      assert.equal((await reloaded.getChatSnapshot(renamedChat.id))?.chat.title, 'New chat');
    } finally {
      await reloaded.dispose();
    }
  } finally {
    await engine.dispose();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
