// Comprehensive integration tests for ../src/drivers inside
// @constructive-db/host-daemon:
//  - createDriverHostHarness (streaming, images, tools, approvals, steering, abort)
//  - ExternalSessionRef persistence & resumeRef across HostEngine restarts
//  - Mid-thread harness switching & bounded TranscriptHandoff (live + restart)
//  - HostApprovalGate HoldLedger hardening (idempotency, sameInput, claim, epoch fencing)
//  - Headless loopback MCP tools (create_plan, update_plan_step, clear_plan, run_preflight)
//    and lazy per-chat isolated LoopbackMcpServer lifecycle
//  - createRunLogSyncMirror (Pi v3 projection, constructive.harness.session, dedup,
//    per-chat serialization, error isolation/retry, 64 KiB fitRunLogEntry chunking, GQL store)
//  - CLI --harness resolver (scripted, antigravity, codex, acp:<command>)

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { CHUNK_TYPE, REFERENCE_TYPE, RUN_LOG_ENTRY_BYTES } from '@agentic-kit/run-log';

import { HostApprovalGate } from '../src/approval-gate';
import { isExternalCliHarnessKind, resolveCliHarness } from '../src/cli';
import type { ChatImageInput, ExternalSessionRef, ModelInfo } from '../src/contracts';
import { HARNESS_SESSION_ENTRY_TYPE, type HarnessId } from '../src/contracts';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  AgentDriverSession,
  DriverApprovalDecision,
  DriverSessionOptions,
  DriverTurnInput,
  DriverTurnResult,
} from '../src/drivers';
import { createExternalDriverRegistry } from '../src/drivers';
import { createTurnProjectorCallbacks, RunLogProjector } from '../src/drivers/run-log-projector';
import { HostEventLog } from '../src/event-log';
import { createDriverHostHarness } from '../src/harness';
import {
  createHeadlessMcpTools,
  type HeadlessPlanEvent,
  type HeadlessPreflightResult,
} from '../src/headless-mcp';
import { HostEngine } from '../src/host-engine';
import type { RemoteRun } from '../src/run-log-gql';
import {
  createRunLogSyncMirror,
  type RunLogGqlMirrorClient,
  type SyncRunEventRecord,
  type SyncRunLogAppendStore,
  type SyncTranscriptEntry,
} from '../src/sync-mirror';
import type { HostChatSnapshot, HostWorkspace } from '../src/types';

const DEFAULT_DRIVER_CAPS: AgentDriverCapabilities = {
  steer: true,
  images: true,
  compact: false,
  nativeTools: true,
  mcpBridge: true,
  customApprovalCards: false,
  resumableFromRunLog: true,
  supportsPermissionModes: true,
};

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 4000,
): Promise<void> {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`waitFor timed out after ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

interface FakeDriverHooks {
  id: HarnessId;
  name?: string;
  models?: ModelInfo[];
  onCreateSession?: (opts: DriverSessionOptions) => void;
  onRunTurn: (
    opts: DriverSessionOptions,
    input: DriverTurnInput,
    state: {
      steered: string[];
      sessionRef?: ExternalSessionRef;
      setSessionRef(ref: ExternalSessionRef): void;
      model?: { provider: string; id: string };
      thinkingLevel?: string;
    },
  ) => Promise<DriverTurnResult>;
  onDisposeSession?: (chatId: string) => void;
}

function createFakeAgentDriver(hooks: FakeDriverHooks): AgentDriver & {
  createdOptions: DriverSessionOptions[];
  disposedChats: string[];
} {
  const createdOptions: DriverSessionOptions[] = [];
  const disposedChats: string[] = [];
  const models: ModelInfo[] = hooks.models ?? [
    {
      provider: `harness:${hooks.id}`,
      id: `${hooks.id}-default`,
      name: `${hooks.name ?? hooks.id} Default`,
      harness: hooks.id,
      harnessName: hooks.name ?? hooks.id,
      supportsImages: true,
      contextWindow: 200_000,
    },
  ];

  return {
    id: hooks.id,
    name: hooks.name ?? hooks.id,
    capabilities: DEFAULT_DRIVER_CAPS,
    createdOptions,
    disposedChats,
    async probe() {
      return {
        id: hooks.id,
        name: hooks.name ?? hooks.id,
        installed: true,
        authState: 'ready',
        models,
      };
    },
    async listModels() {
      return models;
    },
    async createSession(opts: DriverSessionOptions): Promise<AgentDriverSession> {
      createdOptions.push(opts);
      hooks.onCreateSession?.(opts);
      const state: {
        steered: string[];
        sessionRef?: ExternalSessionRef;
        setSessionRef(ref: ExternalSessionRef): void;
        model?: { provider: string; id: string };
        thinkingLevel?: string;
      } = {
        steered: [],
        sessionRef: opts.resumeRef,
        model: opts.model,
        thinkingLevel: opts.thinkingLevel,
        setSessionRef(ref: ExternalSessionRef) {
          state.sessionRef = ref;
        },
      };

      return {
        id: opts.chatId,
        harness: hooks.id,
        capabilities: DEFAULT_DRIVER_CAPS,
        getExternalSessionRef() {
          return state.sessionRef;
        },
        async runTurn(input: DriverTurnInput): Promise<DriverTurnResult> {
          return hooks.onRunTurn(opts, input, state);
        },
        steer(text: string) {
          state.steered.push(text);
          return true;
        },
        async setModel(provider: string, id: string) {
          state.model = { provider, id };
        },
        async setThinkingLevel(level) {
          state.thinkingLevel = level;
        },
        async dispose() {
          disposedChats.push(opts.chatId);
          hooks.onDisposeSession?.(opts.chatId);
        },
      };
    },
  };
}

function createMemoryAppendStore(): SyncRunLogAppendStore & {
  recordsByRun: Map<string, SyncRunEventRecord[]>;
  appendCalls: Array<{ runId: string; entries: SyncTranscriptEntry[] }>;
  } {
  const recordsByRun = new Map<string, SyncRunEventRecord[]>();
  const seenByRun = new Map<string, Set<string>>();
  const appendCalls: Array<{ runId: string; entries: SyncTranscriptEntry[] }> = [];

  return {
    recordsByRun,
    appendCalls,
    async append(runId, entries, options) {
      appendCalls.push({ runId, entries: [...entries] });
      let list = recordsByRun.get(runId);
      if (!list) {
        list = [];
        recordsByRun.set(runId, list);
      }
      let seen = seenByRun.get(runId);
      if (!seen) {
        seen = new Set();
        seenByRun.set(runId, seen);
      }
      const written: SyncRunEventRecord[] = [];
      for (const entry of entries) {
        const key = `${runId}:${String(entry.id ?? JSON.stringify(entry))}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const rec: SyncRunEventRecord = {
          runId,
          seq: list.length + 1,
          recordedAt:
            typeof entry.timestamp === 'string'
              ? entry.timestamp
              : (options?.recordedAt ?? new Date().toISOString()),
          transcriptFormat: options?.transcriptFormat ?? 'pi',
          transcriptVersion: options?.transcriptVersion ?? 3,
          entry,
        };
        list.push(rec);
        written.push(rec);
      }
      return written;
    },
  };
}

async function callMcpJsonRpc(
  url: string,
  token: string,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

test('createDriverHostHarness bridges streaming, images, tools, approvals, steering, abort, and externalSession', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-driver-bridge-'));
  const observedImages: Array<ChatImageInput[] | undefined> = [];
  const observedApprovals: DriverApprovalDecision[] = [];
  let releaseAbortableTurn: (() => void) | null = null;
  let observedSteers: string[] = [];
  let observedModel: { provider: string; id: string } | undefined;
  let observedThinking: string | undefined;

  const driver = createFakeAgentDriver({
    id: 'antigravity',
    name: 'Antigravity',
    async onRunTurn(_opts, input, state) {
      observedImages.push(input.images);
      observedModel = state.model;
      observedThinking = state.thinkingLevel;

      if (input.prompt === 'TURN_FULL') {
        const ref: ExternalSessionRef = {
          harness: 'antigravity',
          sessionId: 'agy-sess-1',
          updatedAt: 1000,
        };
        state.setSessionRef(ref);
        input.callbacks.onSessionRef?.(ref);
        input.callbacks.onThinkingDelta('Analyzing repo...');
        input.callbacks.onToolStart({
          id: 'tc-1',
          name: 'bash',
          input: { command: 'pnpm test' },
        });
        const allowOnce = await input.callbacks.requestApproval({
          requestId: 'req-1',
          toolCallId: 'tc-1',
          toolName: 'bash',
          title: 'Run tests',
          description: 'Execute pnpm test',
          input: { command: 'pnpm test' },
        });
        observedApprovals.push(allowOnce);
        input.callbacks.onToolEnd({
          id: 'tc-1',
          output: allowOnce.approved ? 'PASS' : 'DENIED',
          isError: !allowOnce.approved,
        });

        input.callbacks.onToolStart({
          id: 'tc-2',
          name: 'write_file',
          input: { path: 'a.txt' },
        });
        const allowAlways = await input.callbacks.requestApproval({
          requestId: 'req-2',
          toolCallId: 'tc-2',
          toolName: 'write_file',
          title: 'Write a.txt',
          input: { path: 'a.txt' },
        });
        observedApprovals.push(allowAlways);
        input.callbacks.onToolEnd({
          id: 'tc-2',
          output: 'ok',
        });

        input.callbacks.onContextUsage?.({
          tokens: 12_000,
          contextWindow: 200_000,
          percent: 6,
        });
        input.callbacks.onTextDelta('All ');
        input.callbacks.onTextDelta('done!');
        return {
          finalText: 'All done!',
          finalThinking: 'Analyzing repo...',
          externalSession: ref,
        };
      }

      if (input.prompt === 'TURN_STEER_ABORT') {
        input.callbacks.onTextDelta('Partial output...');
        await new Promise<void>((resolve) => {
          releaseAbortableTurn = resolve;
          input.signal.addEventListener('abort', () => resolve(), { once: true });
        });
        observedSteers = [...state.steered];
        const denyOnAbort = await input.callbacks.requestApproval({
          requestId: 'req-abort',
          toolName: 'bash',
          title: 'Should auto-deny on abort',
        });
        observedApprovals.push(denyOnAbort);
        return {
          finalText: 'Partial output...',
          stopReason: input.signal.aborted ? 'aborted' : 'stop',
        };
      }

      return { finalText: 'unexpected', stopReason: 'error', errorMessage: 'boom' };
    },
  });

  const harness = createDriverHostHarness(driver, { hostMachineId: 'machine-1' });
  const engine = new HostEngine({
    hostId: 'machine-1',
    kind: 'headless',
    stateDir: path.join(tmpDir, 'state'),
    harness,
    initialWorkspaces: [{ id: 'ws-1', name: 'demo', cwd: tmpDir }],
    enableHeadlessMcp: false,
  });

  try {
    const models = await engine.listModels();
    assert.equal(models.length, 1);
    assert.equal(models[0].harness, 'antigravity');
    assert.equal(models[0].supportsImages, true);

    const chat = await engine.createChat({ workspaceId: 'ws-1', title: 'Driver test' });
    assert.equal(chat.harness, 'antigravity');
    await engine.setModel(chat.id, 'harness:antigravity', 'antigravity-default');
    await engine.setThinkingLevel(chat.id, 'high');

    const liveDeltas: string[] = [];
    const unsub = engine.events.subscribe((ev) => {
      if (ev.payload.kind === 'text_delta') liveDeltas.push(ev.payload.delta);
    });

    await engine.prompt(chat.id, {
      text: 'TURN_FULL',
      images: [{ name: 'shot.png', mimeType: 'image/png', base64: 'iVBORw0KGgo=' }],
    });

    await waitFor(async () => (await engine.listApprovals(chat.id)).length === 1);
    const [ask1] = await engine.listApprovals(chat.id);
    assert.equal(ask1.tool, 'bash');
    assert.equal(ask1.toolCallId, 'tc-1');
    await engine.resolveApproval(ask1.id, 'allow');

    await waitFor(async () => {
      const asks = await engine.listApprovals(chat.id);
      return asks.length === 1 && asks[0].tool === 'write_file';
    });
    const [ask2] = await engine.listApprovals(chat.id);
    await engine.resolveApproval(ask2.id, 'allow_always');

    await waitFor(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    unsub();

    const snap1 = (await engine.getChatSnapshot(chat.id))!;
    assert.deepEqual(liveDeltas, ['All ', 'done!']);
    assert.deepEqual(observedApprovals, [
      { approved: true, scope: 'once' },
      { approved: true, scope: 'session' },
    ]);
    assert.deepEqual(observedImages[0], [{ data: 'iVBORw0KGgo=', mimeType: 'image/png' }]);
    assert.deepEqual(observedModel, { provider: 'harness:antigravity', id: 'antigravity-default' });
    assert.equal(observedThinking, 'high');
    assert.equal(snap1.chat.externalSession?.sessionId, 'agy-sess-1');
    assert.equal(snap1.chat.externalSession?.harness, 'antigravity');
    assert.equal(snap1.chat.externalSession?.hostMachineId, 'machine-1');
    assert.deepEqual(snap1.contextUsage, { tokens: 12_000, contextWindow: 200_000, percent: 6 });
    assert.deepEqual(
      snap1.tools.map((t) => [t.id, t.status]),
      [
        ['tc-1', 'ok'],
        ['tc-2', 'ok'],
      ],
    );

    // Mid-turn steer + cooperative abort
    await engine.prompt(chat.id, { text: 'TURN_STEER_ABORT' });
    await waitFor(() => releaseAbortableTurn !== null);

    const steerRes = await engine.steer(chat.id, 'Keep it brief');
    assert.equal(steerRes.steered, true);

    const stopRes = await engine.interrupt(chat.id);
    assert.equal(stopRes.stopped, true);
    await waitFor(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);

    assert.deepEqual(observedSteers, ['Keep it brief']);
    assert.equal(observedApprovals[2]?.approved, false);
    assert.equal(observedApprovals[2]?.stopped, true);
    const snap2 = (await engine.getChatSnapshot(chat.id))!;
    const lastAssistant = [...snap2.messages].reverse().find((m) => m.role === 'assistant');
    assert.equal(lastAssistant?.interrupted, true);
    assert.equal(lastAssistant?.text, 'Partial output...');

    // Driver stopReason='error' marks turn as failed
    await engine.prompt(chat.id, { text: 'TRIGGER_ERROR' });
    await waitFor(async () => (await engine.getChatSnapshot(chat.id))?.chat.status === 'error');
    const turnEnds = engine.events
      .forChat(chat.id)
      .flatMap((e) => (e.payload.kind === 'turn_end' ? [e.payload] : []));
    const lastEnd = turnEnds[turnEnds.length - 1];
    assert.equal(lastEnd?.ok, false);
    assert.equal(lastEnd?.error, 'boom');
  } finally {
    await engine.dispose();
    await harness.dispose?.();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HostEngine persists externalSession across restart and passes resumeRef on same-harness resume', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-driver-resume-'));
  const stateDir = path.join(tmpDir, 'state');

  const driver1 = createFakeAgentDriver({
    id: 'claude',
    name: 'Claude Agent',
    async onRunTurn(_opts, input, state) {
      const ref: ExternalSessionRef = {
        harness: 'claude',
        sessionId: 'claude-native-42',
        hostMachineId: 'host-resume',
        updatedAt: Date.now(),
      };
      state.setSessionRef(ref);
      input.callbacks.onSessionRef?.(ref);
      input.callbacks.onTextDelta('First turn complete');
      return { finalText: 'First turn complete', externalSession: ref };
    },
  });

  const engine1 = new HostEngine({
    hostId: 'host-resume',
    kind: 'headless',
    stateDir,
    harness: createDriverHostHarness(driver1, { hostMachineId: 'host-resume' }),
    initialWorkspaces: [{ id: 'ws-r', name: 'repo', cwd: tmpDir }],
    enableHeadlessMcp: false,
  });

  let chatId = '';
  try {
    const chat = await engine1.createChat({ workspaceId: 'ws-r', title: 'Resume test' });
    chatId = chat.id;
    await engine1.prompt(chatId, { text: 'Remember secret code 7788' });
    await waitFor(async () => (await engine1.getChatSnapshot(chatId))?.activeTurnId === null);

    // Verify persisted host-state.json has harness + externalSession
    const persistedRaw = JSON.parse(
      await fs.readFile(path.join(stateDir, 'host-state.json'), 'utf8'),
    ) as {
      chats: Array<{
        summary: { id: string; harness?: string; externalSession?: ExternalSessionRef };
      }>;
    };
    const savedChat = persistedRaw.chats.find((c) => c.summary.id === chatId);
    assert.equal(savedChat?.summary.harness, 'claude');
    assert.equal(savedChat?.summary.externalSession?.sessionId, 'claude-native-42');
    assert.equal(savedChat?.summary.externalSession?.cwd, tmpDir);
  } finally {
    await engine1.dispose();
  }

  // Restart daemon with a fresh HostEngine and fresh Claude driver
  const driver2 = createFakeAgentDriver({
    id: 'claude',
    name: 'Claude Agent',
    async onRunTurn(opts, input) {
      assert.equal(opts.resumeRef?.sessionId, 'claude-native-42');
      assert.equal(opts.resumeRef?.harness, 'claude');
      assert.equal(opts.resumeRef?.cwd, tmpDir);
      // Fallback handoff is supplied alongside resumeRef so a driver can recover if native resume fails
      assert.equal(opts.handoff?.fromHarness, 'claude');
      assert.match(opts.handoff?.summaryText ?? '', /Remember secret code 7788/);
      input.callbacks.onTextDelta('Resumed cleanly');
      return { finalText: 'Resumed cleanly' };
    },
  });

  const engine2 = new HostEngine({
    hostId: 'host-resume',
    kind: 'headless',
    stateDir,
    harness: createDriverHostHarness(driver2, { hostMachineId: 'host-resume' }),
    enableHeadlessMcp: false,
  });

  try {
    await engine2.prompt(chatId, { text: 'What was the secret code?' });
    await waitFor(async () => (await engine2.getChatSnapshot(chatId))?.activeTurnId === null);

    assert.equal(driver2.createdOptions.length, 1);
    assert.equal(driver2.createdOptions[0].resumeRef?.sessionId, 'claude-native-42');
    assert.equal(driver2.createdOptions[0].handoff?.fromHarness, 'claude');
    const snap = (await engine2.getChatSnapshot(chatId))!;
    assert.equal(snap.messages.length, 4);
    assert.equal(snap.messages[3].text, 'Resumed cleanly');
  } finally {
    await engine2.dispose();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HostEngine builds bounded TranscriptHandoff on mid-thread harness switch (across restart and live)', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-driver-handoff-'));
  const stateDir = path.join(tmpDir, 'state');

  const agyDriver = createFakeAgentDriver({
    id: 'antigravity',
    name: 'Antigravity',
    async onRunTurn(_opts, input, state) {
      const ref: ExternalSessionRef = {
        harness: 'antigravity',
        sessionId: 'agy-thread-1',
        updatedAt: Date.now(),
      };
      state.setSessionRef(ref);
      input.callbacks.onSessionRef?.(ref);
      input.callbacks.onToolStart({
        id: 'tool-read-1',
        name: 'read_file',
        input: { path: 'README.md' },
      });
      input.callbacks.onToolEnd({
        id: 'tool-read-1',
        output: '# Constructive Architecture',
      });
      input.callbacks.onTextDelta('I inspected README.md.');
      return { finalText: 'I inspected README.md.', externalSession: ref };
    },
  });

  const engine1 = new HostEngine({
    hostId: 'host-switch',
    kind: 'headless',
    stateDir,
    harness: createDriverHostHarness(agyDriver, { hostMachineId: 'host-switch' }),
    initialWorkspaces: [{ id: 'ws-h', name: 'repo', cwd: tmpDir }],
    enableHeadlessMcp: false,
  });

  let chatId = '';
  try {
    const chat = await engine1.createChat({ workspaceId: 'ws-h', title: 'Handoff test' });
    chatId = chat.id;
    await engine1.prompt(chatId, { text: 'Inspect README.md' });
    await waitFor(async () => (await engine1.getChatSnapshot(chatId))?.activeTurnId === null);
  } finally {
    await engine1.dispose();
  }

  // Restart with Claude harness AND Codex registered for a live second mid-thread switch
  const claudeDriver = createFakeAgentDriver({
    id: 'claude',
    name: 'Claude Agent',
    async onRunTurn(_opts, input, state) {
      const ref: ExternalSessionRef = {
        harness: 'claude',
        sessionId: 'claude-after-handoff',
        updatedAt: Date.now(),
      };
      state.setSessionRef(ref);
      input.callbacks.onSessionRef?.(ref);
      input.callbacks.onTextDelta('Continuing from Antigravity handoff.');
      return { finalText: 'Continuing from Antigravity handoff.', externalSession: ref };
    },
  });

  const codexDriver = createFakeAgentDriver({
    id: 'codex',
    name: 'Codex',
    async onRunTurn(_opts, input, state) {
      const ref: ExternalSessionRef = {
        harness: 'codex',
        sessionId: 'codex-after-live-switch',
        updatedAt: Date.now(),
      };
      state.setSessionRef(ref);
      input.callbacks.onSessionRef?.(ref);
      input.callbacks.onTextDelta('Continuing on Codex.');
      return { finalText: 'Continuing on Codex.', externalSession: ref };
    },
  });

  const claudeHarness = createDriverHostHarness(claudeDriver, { hostMachineId: 'host-switch' });
  const codexHarness = createDriverHostHarness(codexDriver, { hostMachineId: 'host-switch' });

  const engine2 = new HostEngine({
    hostId: 'host-switch',
    kind: 'headless',
    stateDir,
    harness: claudeHarness,
    harnesses: {
      claude: claudeHarness,
      codex: codexHarness,
    },
    handoffMaxChars: 4000,
    enableHeadlessMcp: false,
  });

  try {
    // 1. Restart switch: antigravity -> claude
    await engine2.prompt(chatId, { text: 'Now write a summary on Claude' });
    await waitFor(async () => (await engine2.getChatSnapshot(chatId))?.activeTurnId === null);

    assert.equal(claudeDriver.createdOptions.length, 1);
    const claudeOpts = claudeDriver.createdOptions[0];
    assert.equal(claudeOpts.resumeRef, undefined);
    assert.ok(claudeOpts.handoff, 'expected TranscriptHandoff on harness change');
    assert.equal(claudeOpts.handoff.fromHarness, 'antigravity');
    assert.match(claudeOpts.handoff.summaryText, /<constructive_handoff from="antigravity">/);
    assert.match(claudeOpts.handoff.summaryText, /Inspect README\.md/);
    assert.match(claudeOpts.handoff.summaryText, /read_file/);
    assert.match(claudeOpts.handoff.summaryText, /I inspected README\.md\./);
    // Must NOT include the brand-new turn's prompt in the handoff!
    assert.equal(claudeOpts.handoff.summaryText.includes('Now write a summary on Claude'), false);
    assert.ok(claudeOpts.handoff.chars <= 4000);

    const midSnap = (await engine2.getChatSnapshot(chatId))!;
    assert.equal(midSnap.chat.harness, 'claude');
    assert.equal(midSnap.chat.externalSession?.sessionId, 'claude-after-handoff');

    // 2. Live mid-thread switch via setModel('harness:codex', ...): claude -> codex
    await engine2.setModel(chatId, 'harness:codex', 'codex-default');
    assert.deepEqual(claudeDriver.disposedChats, [chatId]);

    await engine2.prompt(chatId, { text: 'Finish with Codex' });
    await waitFor(async () => (await engine2.getChatSnapshot(chatId))?.activeTurnId === null);

    assert.equal(codexDriver.createdOptions.length, 1);
    const codexOpts = codexDriver.createdOptions[0];
    assert.equal(codexOpts.resumeRef, undefined);
    assert.ok(codexOpts.handoff);
    assert.equal(codexOpts.handoff.fromHarness, 'claude');
    assert.match(codexOpts.handoff.summaryText, /Continuing from Antigravity handoff\./);
    assert.equal(codexOpts.handoff.summaryText.includes('Finish with Codex'), false);
    assert.ok(codexOpts.handoff.chars <= 4000);

    const finalSnap = (await engine2.getChatSnapshot(chatId))!;
    assert.equal(finalSnap.chat.harness, 'codex');
    assert.equal(finalSnap.chat.externalSession?.sessionId, 'codex-after-live-switch');
  } finally {
    await engine2.dispose();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HostApprovalGate enforces HoldLedger idempotency, canonical sameInput, at-most-once claim, and epoch fencing', async () => {
  const events = new HostEventLog();
  const gate = new HostApprovalGate(events);
  assert.equal(gate.getEpoch(), 1);

  // 1. Immutable input snapshot + canonical sameInput + idempotent multi-device resolution + atomic claim
  const mutableInput: Record<string, unknown> = {
    command: 'pnpm test',
    cwd: '/repo',
    flags: ['--run'],
  };
  const p1 = gate.request({
    id: 'apr-1',
    chatId: 'chat-1',
    toolCallId: 'tc-1',
    tool: 'bash',
    title: 'Run tests',
    message: 'Allow pnpm test?',
    input: mutableInput,
  });

  // Mutating original input object after request() must NOT alter the snapshotted hold input
  mutableInput.command = 'rm -rf /';

  // Mismatched expectedInput on decide() is rejected without consuming the hold
  const wrongDecide = gate.decide('apr-1', 'allow', {
    resolvedBy: 'device-a',
    expectedInput: { command: 'rm -rf /', cwd: '/repo', flags: ['--run'] },
  });
  assert.equal(wrongDecide.resolved, false);
  assert.equal(wrongDecide.reason, 'input_mismatch');
  assert.equal(gate.list('chat-1').length, 1);

  // First valid decide() wins
  const d1 = gate.decide('apr-1', 'allow', {
    resolvedBy: 'device-a',
    expectedInput: { flags: ['--run'], cwd: '/repo', command: 'pnpm test', ignored: undefined },
  });
  assert.equal(d1.resolved, true);
  assert.equal(await p1, 'allow');

  // Second concurrent device click is strictly idempotent
  const d2 = gate.decide('apr-1', 'deny', { resolvedBy: 'device-b' });
  assert.equal(d2.resolved, false);
  assert.equal(d2.reason, 'already_resolved:allow');

  // Claim with tampered input fails without consuming the hold
  const badClaim = gate.claim('apr-1', { command: 'rm -rf /', cwd: '/repo', flags: ['--run'] });
  assert.equal(badClaim.ok, false);
  if (!badClaim.ok) assert.equal(badClaim.reason, 'input_mismatch');

  // Claim with canonically identical input (different key order + undefined key) succeeds once
  const goodClaim = gate.claim('apr-1', {
    cwd: '/repo',
    flags: ['--run'],
    command: 'pnpm test',
    extra: undefined,
  });
  assert.equal(goodClaim.ok, true);
  if (goodClaim.ok) {
    assert.equal(goodClaim.answer.approved, true);
    assert.equal(goodClaim.answer.decision, 'allow');
  }

  // Second claim fails with already_claimed (at-most-once execution invariant)
  const dupClaim = gate.claim('apr-1', { command: 'pnpm test', cwd: '/repo', flags: ['--run'] });
  assert.equal(dupClaim.ok, false);
  if (!dupClaim.ok) assert.equal(dupClaim.reason, 'already_claimed');

  // 2. Desktop-only card refuses remote callers without consuming the hold
  const pDesktop = gate.request({
    id: 'apr-desktop',
    chatId: 'chat-1',
    tool: 'plan_app',
    title: 'Confirm build plan',
    message: 'Requires host desktop',
    desktopOnly: true,
    input: { app: 'crm' },
  });
  const remoteAttempt = gate.decide('apr-desktop', 'allow', { isRemote: true });
  assert.equal(remoteAttempt.resolved, false);
  assert.match(remoteAttempt.reason ?? '', /desktop_only/);
  const localAttempt = gate.decide('apr-desktop', 'allow', { isRemote: false });
  assert.equal(localAttempt.resolved, true);
  assert.equal(await pDesktop, 'allow');

  // 3. Epoch fencing invalidates both pending and unclaimed-approved holds from earlier epochs
  const pStalePending = gate.request({
    id: 'apr-stale-pending',
    chatId: 'chat-2',
    tool: 'bash',
    title: 'Pending across reset',
    message: 'Should be fenced on epoch bump',
    input: { command: 'echo hi' },
  });
  const pStaleApproved = gate.request({
    id: 'apr-stale-approved',
    chatId: 'chat-2',
    tool: 'bash',
    title: 'Approved before reset',
    message: 'Unclaimed before epoch bump',
    input: { command: 'echo ok' },
  });
  assert.equal(gate.decide('apr-stale-approved', 'allow').resolved, true);
  assert.equal(await pStaleApproved, 'allow');

  const nextEpoch = gate.bumpEpoch('restart');
  assert.equal(nextEpoch, 2);

  // Stale pending promise immediately unblocks with 'deny'
  assert.equal(await pStalePending, 'deny');
  assert.equal(gate.list().length, 0);

  // Late decide() on old-epoch hold fails with epoch_mismatch
  const staleDecide = gate.decide('apr-stale-pending', 'allow');
  assert.equal(staleDecide.resolved, false);
  assert.equal(staleDecide.reason, 'epoch_mismatch');

  // Late claim() on old-epoch approved hold fails with epoch_mismatch
  const staleClaim = gate.claim('apr-stale-approved', { command: 'echo ok' });
  assert.equal(staleClaim.ok, false);
  if (!staleClaim.ok) assert.equal(staleClaim.reason, 'epoch_mismatch');

  // New hold in epoch 2 works normally
  const pFresh = gate.request({
    id: 'apr-epoch-2',
    chatId: 'chat-2',
    tool: 'bash',
    title: 'Fresh epoch 2 hold',
    message: 'Should succeed',
    input: { command: 'echo v2' },
  });
  assert.equal(gate.decide('apr-epoch-2', 'allow').resolved, true);
  assert.equal(await pFresh, 'allow');
  assert.equal(gate.claim('apr-epoch-2', { command: 'echo v2' }).ok, true);
});

test('Headless loopback MCP tools (create_plan, update_plan_step, clear_plan, run_preflight) & per-chat token isolation in HostEngine', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-headless-mcp-'));
  const repoDir = path.join(tmpDir, 'repo');
  await fs.mkdir(repoDir, { recursive: true });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Preflight Repo\n', 'utf8');
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir });
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });

  const planEvents: HeadlessPlanEvent[] = [];
  const driver = createFakeAgentDriver({
    id: 'antigravity',
    name: 'Antigravity',
    async onRunTurn(opts, input) {
      assert.ok(opts.mcpEndpoint, 'external driver session must receive loopback mcpEndpoint');
      input.callbacks.onTextDelta(`endpoint=${opts.mcpEndpoint.name}`);
      return { finalText: `endpoint=${opts.mcpEndpoint.name}` };
    },
  });

  const engine = new HostEngine({
    hostId: 'mcp-host',
    kind: 'headless',
    harness: createDriverHostHarness(driver, { hostMachineId: 'mcp-host' }),
    initialWorkspaces: [{ id: 'ws-mcp', name: 'repo', cwd: repoDir }],
    onPlanEvent: (ev) => planEvents.push(ev),
    checkBinary: async (bin) =>
      bin === 'pnpm' ? { available: false } : { available: true, version: `${bin} 9.9.9` },
  });

  try {
    // Lazily started: server does NOT exist before first external chat prompt
    assert.equal(engine.getMcpServer(), undefined);

    const chat1 = await engine.createChat({ workspaceId: 'ws-mcp', title: 'Chat 1' });
    const chat2 = await engine.createChat({ workspaceId: 'ws-mcp', title: 'Chat 2' });
    assert.equal(engine.getMcpServer(), undefined);

    await engine.prompt(chat1.id, { text: 'start 1' });
    await engine.prompt(chat2.id, { text: 'start 2' });
    await waitFor(async () => {
      const s1 = await engine.getChatSnapshot(chat1.id);
      const s2 = await engine.getChatSnapshot(chat2.id);
      return s1?.activeTurnId === null && s2?.activeTurnId === null;
    });

    assert.equal(engine.getMcpServer()?.isStarted(), true);
    const ep1 = engine.getMcpEndpoint(chat1.id);
    const ep2 = engine.getMcpEndpoint(chat2.id);
    assert.ok(ep1 && ep2);
    assert.notEqual(ep1.token, ep2.token, 'each chat must receive an isolated bearer token');
    assert.notEqual(ep1.url, ep2.url);

    // Anti-CSRF Origin header must be rejected with 403
    const originRes = await callMcpJsonRpc(
      ep1.url,
      ep1.token,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { origin: 'https://evil.example' },
    );
    assert.equal(originRes.status, 403);

    // Cross-chat token mismatch must be rejected with 401
    const crossRes = await callMcpJsonRpc(ep1.url, ep2.token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    assert.equal(crossRes.status, 401);

    // List tools over real loopback HTTP JSON-RPC
    const listRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    assert.equal(listRes.status, 200);
    const toolNames = ((listRes.json.result as { tools: Array<{ name: string }> }).tools ?? []).map(
      (t) => t.name,
    );
    expect(toolNames.sort()).toEqual([
      'clear_plan',
      'create_plan',
      'run_preflight',
      'update_plan_step',
    ]);

    // Invoke create_plan -> update_plan_step -> clear_plan
    const createRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'create_plan', arguments: { steps: ['Inspect', 'Implement', 'Verify'] } },
    });
    assert.equal(createRes.status, 200);
    assert.equal((createRes.json.result as { isError?: boolean }).isError, undefined);

    const updateRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'update_plan_step', arguments: { step: 2, status: 'in_progress' } },
    });
    assert.equal(updateRes.status, 200);
    const updateStructured = (
      updateRes.json.result as {
        structuredContent: { step: number; status: string; label: string; total: number };
      }
    ).structuredContent;
    expect(updateStructured).toEqual({
      step: 2,
      status: 'in_progress',
      label: 'Implement',
      total: 3,
    });

    const clearRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'clear_plan', arguments: {} },
    });
    assert.equal(clearRes.status, 200);

    assert.deepEqual(
      planEvents.map((e) => [e.kind, e.chatId]),
      [
        ['created', chat1.id],
        ['step_updated', chat1.id],
        ['cleared', chat1.id],
      ],
    );

    // Invoke run_preflight -> reports git repo + missing pnpm cleanly without Electron
    const preflightRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'run_preflight', arguments: {} },
    });
    assert.equal(preflightRes.status, 200);
    const pf = (preflightRes.json.result as { structuredContent: HeadlessPreflightResult })
      .structuredContent;
    assert.equal(pf.cwdExists, true);
    assert.equal(pf.cwdIsDirectory, true);
    assert.equal(pf.isGitRepo, true);
    assert.equal(pf.gitBranch, 'main');
    assert.equal(pf.gitDirty, false);
    assert.equal(pf.binaries.git.available, true);
    assert.equal(pf.binaries.node.available, true);
    assert.equal(pf.binaries.pnpm.available, false);
    expect(pf.missing).toEqual(['pnpm']);
    assert.equal(pf.ok, false);

    // Path escape attempt on run_preflight must be rejected cleanly
    const escapeRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'run_preflight', arguments: { cwd: '../outside' } },
    });
    assert.equal(escapeRes.status, 200);
    assert.equal((escapeRes.json.result as { isError?: boolean }).isError, true);

    // Deleting chat1 immediately revokes chat1's token while chat2 stays valid
    await engine.deleteChat(chat1.id);
    const revokedRes = await callMcpJsonRpc(ep1.url, ep1.token, {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/list',
    });
    assert.equal(revokedRes.status, 401);

    const chat2StillValid = await callMcpJsonRpc(ep2.url, ep2.token, {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/list',
    });
    assert.equal(chat2StillValid.status, 200);

    // Direct standalone createHeadlessMcpTools sanity check (all binaries available -> ok: true)
    const directTools = createHeadlessMcpTools({
      cwd: repoDir,
      checkBinary: async (bin) => ({ available: true, version: `${bin} 1.0.0` }),
    });
    const pfTool = directTools.find((t) => t.name === 'run_preflight')!;
    const directPf = await pfTool.execute(
      {},
      {
        callId: 'c1',
        signal: new AbortController().signal,
        reportProgress: () => {},
      },
    );
    assert.equal((directPf.structuredContent as unknown as HeadlessPreflightResult).ok, true);
  } finally {
    const serverRef = engine.getMcpServer();
    await engine.dispose();
    assert.equal(
      serverRef?.isStarted(),
      false,
      'engine.dispose() must close owned LoopbackMcpServer',
    );
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('createRunLogSyncMirror projects deduplicated Pi v3 entries, isolates errors, serializes per chat, and chunks >64 KiB entries', async () => {
  const workspace: HostWorkspace = {
    id: 'ws-sync',
    name: 'demo',
    cwd: '/tmp/demo',
    createdAt: 1000,
    updatedAt: 1000,
  };

  // 1. Deduplication + constructive.harness.session + retry after transient error + per-chat serialization
  const innerStore = createMemoryAppendStore();
  let failOnce = true;
  let activeForChat = 0;
  let maxConcurrentForChat = 0;
  const errors: Array<{ chatId: string; phase: string }> = [];

  const flakyStore: SyncRunLogAppendStore = {
    async append(runId, entries, options) {
      activeForChat += 1;
      maxConcurrentForChat = Math.max(maxConcurrentForChat, activeForChat);
      try {
        await new Promise((r) => setTimeout(r, 15));
        if (failOnce) {
          failOnce = false;
          throw new Error('simulated transient backend outage');
        }
        return await innerStore.append(runId, entries, options);
      } finally {
        activeForChat -= 1;
      }
    },
  };

  const mirror = createRunLogSyncMirror({
    store: flakyStore,
    hostMachineId: 'host-sync-1',
    onError: (_err, ctx) => errors.push(ctx),
  });

  const baseSnapshot: HostChatSnapshot = {
    chat: {
      id: 'chat-sync-1',
      workspaceId: workspace.id,
      title: 'Sync test',
      status: 'idle',
      createdAt: 1000,
      updatedAt: 2000,
      harness: 'claude',
      model: { provider: 'harness:claude', id: 'claude-sonnet-4-5' },
      externalSession: {
        harness: 'claude',
        sessionId: 'claude-native-99',
        updatedAt: 1500,
      },
    },
    messages: [
      { id: 'm-user-1', role: 'user', text: 'Run build', at: 1100 },
      {
        id: 'm-asst-1',
        role: 'assistant',
        text: 'Build succeeded.',
        thinking: 'Checking...',
        at: 1900,
      },
    ],
    tools: [
      {
        id: 't-1',
        turnId: 'turn-1',
        name: 'bash',
        input: { cmd: 'pnpm build' },
        status: 'ok',
        output: 'compiled ok',
        startedAt: 1200,
        endedAt: 1600,
      },
    ],
    pendingApprovals: [],
    activeTurnId: null,
    lastSeq: 5,
  };

  // Fire two concurrent snapshot updates for the same chat:
  // #1 fails transiently (never throws!), #2 serializes behind #1 and succeeds with all pending entries!
  await Promise.all([
    mirror.onSnapshotChanged(baseSnapshot, workspace),
    mirror.onSnapshotChanged(baseSnapshot, workspace),
  ]);

  assert.equal(maxConcurrentForChat, 1, 'same-chat sync writes must be strictly serialized');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].phase, 'append');

  const written1 = innerStore.recordsByRun.get('chat-sync-1') ?? [];
  assert.ok(
    written1.length >= 5,
    `expected header+harness+user+toolCall+toolResult+assistant, got ${written1.length}`,
  );
  assert.equal(written1[0].entry.type, 'session');
  assert.equal(written1[0].entry.version, 3);
  assert.equal(written1[0].transcriptFormat, 'pi');
  assert.equal(written1[0].transcriptVersion, 3);

  const harnessEntry = written1.find(
    (r) => r.entry.type === 'custom' && r.entry.customType === HARNESS_SESSION_ENTRY_TYPE,
  );
  assert.ok(harnessEntry, 'expected constructive.harness.session entry');
  assert.equal(
    (harnessEntry.entry.data as { nativeSessionId: string }).nativeSessionId,
    'claude-native-99',
  );
  assert.equal((harnessEntry.entry.data as { hostMachineId: string }).hostMachineId, 'host-sync-1');

  // Re-sending identical snapshot must NOT call store.append again (zero duplicates)
  const callsBeforeDup = innerStore.appendCalls.length;
  await mirror.onSnapshotChanged(baseSnapshot, workspace);
  assert.equal(innerStore.appendCalls.length, callsBeforeDup);

  // 2. Oversized entry (> 64 KiB) is automatically chunked via fitRunLogEntry
  const hugeText = 'X'.repeat(90_000);
  const hugeSnapshot: HostChatSnapshot = {
    ...baseSnapshot,
    chat: { ...baseSnapshot.chat, updatedAt: 3000 },
    messages: [
      ...baseSnapshot.messages,
      { id: 'm-user-2', role: 'user', text: 'Dump log', at: 2100 },
      { id: 'm-asst-huge', role: 'assistant', text: hugeText, at: 2500 },
    ],
  };
  await mirror.onSnapshotChanged(hugeSnapshot, workspace);

  const allRecords = innerStore.recordsByRun.get('chat-sync-1') ?? [];
  for (const rec of allRecords) {
    assert.ok(
      Buffer.byteLength(JSON.stringify(rec.entry)) <= RUN_LOG_ENTRY_BYTES,
      'every appended entry must fit within 64 KiB RUN_LOG_ENTRY_BYTES',
    );
  }
  const chunks = allRecords.filter(
    (r) => r.entry.type === 'custom' && r.entry.customType === CHUNK_TYPE,
  );
  const refs = allRecords.filter(
    (r) => r.entry.type === 'custom' && r.entry.customType === REFERENCE_TYPE,
  );
  assert.ok(chunks.length > 10, `expected >10 chunks for 90 KiB message, got ${chunks.length}`);
  assert.equal(refs.length, 1);

  // Reassemble chunks and verify exact payload integrity
  const refEntryId = String(refs[0].entry.id);
  const reassembledJson = chunks
    .filter((c) => (c.entry.data as { entryId: string }).entryId === refEntryId)
    .sort(
      (a, b) =>
        (a.entry.data as { index: number }).index - (b.entry.data as { index: number }).index,
    )
    .map((c) => (c.entry.data as { text: string }).text)
    .join('');
  const reassembled = JSON.parse(reassembledJson) as {
    message: { content: Array<{ type: string; text: string }> };
  };
  assert.equal(reassembled.message.content[0]?.text, hugeText);
});

test('createRunLogSyncMirror integrates with RunLogGql + RunLogEventStore lifecycle', async () => {
  const appendedEvents: Array<{ runId: string; seq: number; entry: unknown }> = [];
  const runPatches: Array<{ id: string; patch: Record<string, unknown> }> = [];
  let createdRun: RemoteRun | null = null;

  const mockGql: RunLogGqlMirrorClient = {
    async listRuns() {
      return [];
    },
    async createRun(input) {
      createdRun = {
        id: 'run-gql-1',
        threadId: input.threadId,
        status: input.status,
        placement: input.placement,
        lastEventSeq: 0,
        startedAt: input.startedAt ?? new Date().toISOString(),
        finishedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return createdRun;
    },
    async appendEvent(input) {
      appendedEvents.push({ runId: input.runId, seq: input.seq, entry: input.entry });
      return { runId: input.runId, seq: input.seq, recordedAt: input.recordedAt };
    },
    async updateRun(id, patch) {
      runPatches.push({ id, patch: patch as Record<string, unknown> });
      if (createdRun && createdRun.id === id) {
        createdRun = {
          ...createdRun,
          ...(patch.lastEventSeq !== undefined ? { lastEventSeq: patch.lastEventSeq } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
        };
      }
      return createdRun;
    },
    async getRun(id) {
      return createdRun?.id === id ? createdRun : null;
    },
    async read() {
      return { records: [], cursor: { afterSeq: 0 } };
    },
  };

  const mirror = createRunLogSyncMirror({
    gql: mockGql,
    placement: 'machine:m-1',
    hostMachineId: 'm-1',
  });

  const ws: HostWorkspace = {
    id: 'ws-gql',
    name: 'gql-repo',
    cwd: '/tmp/gql-repo',
    createdAt: 1000,
    updatedAt: 1000,
  };
  const snap: HostChatSnapshot = {
    chat: {
      id: 'chat-gql-1',
      workspaceId: ws.id,
      title: 'GQL sync',
      status: 'idle',
      createdAt: 1000,
      updatedAt: 2000,
      externalSession: { harness: 'codex', sessionId: 'codex-1' },
    },
    messages: [{ id: 'm1', role: 'user', text: 'hello gql', at: 1500 }],
    tools: [],
    pendingApprovals: [],
    activeTurnId: null,
    lastSeq: 1,
  };

  await mirror.onSnapshotChanged(snap, ws);
  assert.equal(createdRun?.id, 'run-gql-1');
  assert.equal(createdRun?.placement, 'machine:m-1');
  assert.deepEqual(
    appendedEvents.map((e) => e.seq),
    [1, 2, 3],
  );
  assert.ok(runPatches.some((p) => p.patch.lastEventSeq === 3));

  await mirror.onChatDeleted?.('chat-gql-1');
  assert.ok(runPatches.some((p) => p.patch.status === 'succeeded'));
});

test('HostEngine + createDriverHostHarness + createRunLogSyncMirror end-to-end off-hot-path sync and shutdown epoch bump', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-engine-sync-e2e-'));
  const store = createMemoryAppendStore();
  let failFirst = true;
  const syncErrors: string[] = [];

  const mirror = createRunLogSyncMirror({
    store: {
      async append(runId, entries, options) {
        if (failFirst) {
          failFirst = false;
          throw new Error('offline on first mirror');
        }
        return store.append(runId, entries, options);
      },
    },
    hostMachineId: 'host-e2e-sync',
    onError: (_err, ctx) => syncErrors.push(ctx.phase),
  });

  const driver = createFakeAgentDriver({
    id: 'codex',
    name: 'Codex',
    async onRunTurn(_opts, input, state) {
      const ref: ExternalSessionRef = {
        harness: 'codex',
        sessionId: 'codex-thread-e2e',
        updatedAt: Date.now(),
      };
      state.setSessionRef(ref);
      input.callbacks.onSessionRef?.(ref);
      input.callbacks.onTextDelta(`Reply to ${input.prompt}`);
      return { finalText: `Reply to ${input.prompt}`, externalSession: ref };
    },
  });

  const engine = new HostEngine({
    hostId: 'host-e2e-sync',
    kind: 'headless',
    harness: createDriverHostHarness(driver, { hostMachineId: 'host-e2e-sync' }),
    initialWorkspaces: [{ id: 'ws-e2e', name: 'repo', cwd: tmpDir }],
    mirror,
    enableHeadlessMcp: false,
  });

  try {
    const chat = await engine.createChat({ workspaceId: 'ws-e2e', title: 'E2E Sync' });
    await engine.prompt(chat.id, { text: 'first prompt' });
    await waitFor(async () => (await engine.getChatSnapshot(chat.id))?.activeTurnId === null);
    await mirror.flush(chat.id);

    assert.equal(syncErrors.length, 1);
    const records = store.recordsByRun.get(chat.id) ?? [];
    assert.ok(records.some((r) => r.entry.type === 'session' && r.entry.version === 3));
    assert.ok(records.some((r) => r.entry.type === 'session' && r.entry.cwd === tmpDir));
    assert.ok(
      records.some(
        (r) =>
          r.entry.type === 'custom' &&
          r.entry.customType === HARNESS_SESSION_ENTRY_TYPE &&
          (r.entry.data as { nativeSessionId?: string }).nativeSessionId === 'codex-thread-e2e',
      ),
    );
    const harnessEntry = records.find((r) => r.entry.customType === HARNESS_SESSION_ENTRY_TYPE);
    assert.equal((harnessEntry?.entry.data as { cwd?: string })?.cwd, tmpDir);
    assert.ok(
      records.some(
        (r) =>
          r.entry.type === 'message' && (r.entry.message as { role?: string }).role === 'assistant',
      ),
    );

    const epochBeforeDispose = engine.approvals.getEpoch();
    await engine.dispose();
    assert.equal(engine.approvals.getEpoch(), epochBeforeDispose + 1);
  } finally {
    await engine.dispose();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('run log round-trips optional external session cwd and records changes to it', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-run-log-cwd-'));
  const filePath = path.join(tmpDir, 'session.jsonl');
  const projector = new RunLogProjector();
  const ref: ExternalSessionRef = { harness: 'codex', sessionId: 'native-thread' };
  try {
    projector.recordSessionHeader(tmpDir);
    createTurnProjectorCallbacks(projector).onSessionRef?.(ref);
    assert.equal(projector.getExternalSessionRef()?.cwd, undefined);

    const callbacks = createTurnProjectorCallbacks(projector, { cwd: tmpDir });
    callbacks.onSessionRef?.(ref);
    assert.equal(projector.getExternalSessionRef()?.cwd, tmpDir);
    const movedCwd = path.join(tmpDir, 'moved');
    callbacks.onSessionRef?.({ ...ref, cwd: movedCwd });

    await fs.writeFile(filePath, projector.getEntries().map((entry) => JSON.stringify(entry)).join('\n'));
    const restored = new RunLogProjector();
    const loaded = await restored.loadFromFile(filePath);
    assert.equal(loaded.header?.cwd, tmpDir);
    assert.equal(restored.getExternalSessionRef()?.cwd, movedCwd);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('the external registry accepts injected drivers and leaves Claude unregistered by default', async () => {
  const builtins = createExternalDriverRegistry();
  assert.equal(builtins.get('claude'), undefined);
  assert.deepEqual(builtins.list().map((driver) => driver.id), ['antigravity', 'codex']);
  const driver = createFakeAgentDriver({
    id: 'claude',
    onRunTurn: async () => { throw new Error('not called'); },
  });
  const injected = createExternalDriverRegistry({ drivers: [driver] });
  try {
    assert.equal(injected.get('claude'), driver);
  } finally {
    await Promise.all([builtins.dispose(), injected.dispose()]);
  }
});

test('resolveCliHarness supports scripted, antigravity, codex, acp:<command>, and rejects invalid values', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-cli-harness-'));
  try {
    assert.equal(isExternalCliHarnessKind('scripted'), false);
    assert.equal(isExternalCliHarnessKind('pi'), false);
    assert.equal(isExternalCliHarnessKind('antigravity'), true);
    assert.equal(isExternalCliHarnessKind('claude'), false);
    await assert.rejects(
      () => resolveCliHarness('claude', { dir: tmpDir, hostMachineId: 'h1' }),
      /Unsupported --harness "claude"/,
    );
    assert.equal(isExternalCliHarnessKind('codex'), true);
    assert.equal(isExternalCliHarnessKind('acp:gemini'), true);

    const scripted = await resolveCliHarness('scripted', { dir: tmpDir, hostMachineId: 'h1' });
    assert.equal(scripted.isExternal, false);
    assert.equal(scripted.harness.name, 'scripted');
    await scripted.dispose();

    for (const kind of ['antigravity', 'codex'] as const) {
      const resolved = await resolveCliHarness(kind, { dir: tmpDir, hostMachineId: 'h1' });
      assert.equal(resolved.isExternal, true);
      assert.equal(resolved.harness.harnessId, kind);
      await resolved.dispose();
    }

    const acp = await resolveCliHarness('acp:my-acp-agent --stdio', {
      dir: tmpDir,
      hostMachineId: 'h1',
      acpArgs: ['--verbose'],
    });
    assert.equal(acp.isExternal, true);
    assert.equal(acp.harness.harnessId, 'acp:my-acp-agent');
    await acp.dispose();

    await assert.rejects(
      () => resolveCliHarness('acp:', { dir: tmpDir, hostMachineId: 'h1' }),
      /requires a command/,
    );
    await assert.rejects(
      () => resolveCliHarness('unknown-harness', { dir: tmpDir, hostMachineId: 'h1' }),
      /Unsupported --harness/,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
