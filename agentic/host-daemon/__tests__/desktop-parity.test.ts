import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { assertApprovalResolutionDetails } from '@agentic-kit/run-log';

import type { HarnessId } from '../src/contracts';
import type { DriverApprovalDecision, DriverApprovalRequest } from '../src/drivers';
import { checkCodeRulesForTool, inspectCodeContent } from '../src/drivers/guard/code-rules';
import { createTurnProjectorCallbacks, RunLogProjector } from '../src/drivers/run-log-projector';
import type { HostHarness } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { startHostHttpServer } from '../src/http-server';
import { createRunLogSyncMirror } from '../src/sync-mirror';
import type { HostChatSnapshot } from '../src/types';
import { until } from './test-helpers';

const RENDERER_FILE = 'packages/app/src/components/ChatPanel.tsx';

test('AI-001 blocks direct browser LLM calls and API-key bypasses in renderer code', () => {
  for (const snippet of [
    'await fetch("https://api.anthropic.com/v1/messages");',
    'await fetch("https://api.openai.com/v1/chat/completions");',
    'await fetch("https://generativelanguage.googleapis.com/v1beta/models");',
    'const headers = { "anthropic-dangerous-direct-browser-access": "true" };',
    'const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true });',
    'import Anthropic from "@anthropic-ai/sdk";',
    "import OpenAI from 'openai';",
    'const sdk = require("@anthropic-ai/sdk");',
  ]) {
    const hit = inspectCodeContent(RENDERER_FILE, snippet);
    assert.equal(hit?.id, 'AI-001', snippet);
    assert.match(hit?.reason ?? '', /custom-tools/);
  }

  assert.equal(inspectCodeContent('packages/api/src/llm.ts', 'import OpenAI from "openai";'), null);
  assert.equal(
    inspectCodeContent(RENDERER_FILE, '// @generated\nimport Anthropic from "@anthropic-ai/sdk";'),
    null,
  );
  assert.equal(
    checkCodeRulesForTool('Bash', {
      command: `cat << 'EOF' > ${RENDERER_FILE}\nfetch("https://api.openai.com/v1/responses");\nEOF`,
    })?.ruleId,
    'AI-001',
  );
});

async function requestThrough(
  request: DriverApprovalRequest,
  decision: DriverApprovalDecision,
) {
  const projector = new RunLogProjector({ sessionId: 'sess-approval' });
  const callbacks = createTurnProjectorCallbacks(projector, {
    downstream: {
      onThinkingDelta: () => {},
      onTextDelta: () => {},
      onToolCall: () => {},
      onToolResult: () => {},
      requestApproval: async () => decision,
    },
  });
  await callbacks.requestApproval(request);
  const [asked, answered] = projector
    .getEntries()
    .flatMap((entry) => (entry.type === 'message' ? [entry.message] : []))
    .filter((message) => message.role === 'custom');
  return { asked, answered };
}

test('projected approval requests keep toolName, reason and desktopOnly', async () => {
  const { asked } = await requestThrough(
    { requestId: 'r1', toolCallId: 'tc-1', toolName: 'bash', description: 'Run pnpm test' },
    { approved: true },
  );
  assert.deepEqual(asked.details, {
    toolCallId: 'tc-1',
    toolName: 'bash',
    reason: 'Run pnpm test',
    desktopOnly: false,
  });

  for (const toolName of ['plan_app', 'mcp__constructive__seed_app', 'constructive:render_variants']) {
    const { asked: card } = await requestThrough({ requestId: 'r2', toolName }, { approved: true });
    assert.deepEqual(card.details, { toolCallId: 'r2', toolName, desktopOnly: true });
  }
});

test('approval resolutions carry outcome for Desktop and decision for run-log', async () => {
  for (const [decision, outcome, legacy] of [
    [{ approved: true }, 'approved', 'approved'],
    [{ approved: false }, 'rejected', 'rejected'],
    [{ approved: false, stopped: true }, 'stopped', 'rejected'],
  ] as const) {
    const { answered } = await requestThrough(
      { requestId: 'r1', toolCallId: 'tc-1', toolName: 'bash' },
      decision,
    );
    assert.equal(answered.content, outcome);
    assert.deepEqual(answered.details, {
      toolCallId: 'tc-1',
      outcome,
      decision: legacy,
      ...(outcome === 'stopped' ? { stopped: true } : {}),
    });
    assert.equal(assertApprovalResolutionDetails(answered.details).decision, legacy);
  }
});

test('sync mirror writes the same approval request and resolution shapes', async () => {
  const mirror = createRunLogSyncMirror({
    store: { append: async () => [] },
  });
  const now = 1_700_000_000_000;
  const call = { name: 'plan_app', input: {}, startedAt: now, endedAt: now + 1 };
  const snapshot: HostChatSnapshot = {
    chat: {
      id: 'chat-mirror',
      workspaceId: 'ws',
      title: 'Mirror',
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    },
    messages: [],
    tools: [{ ...call, id: 'tc-1', status: 'aborted' }],
    pendingApprovals: [
      {
        id: 'apr-1',
        toolCallId: 'tc-1',
        chatId: 'chat-mirror',
        tool: 'plan_app',
        title: 'Approve plan?',
        desktopOnly: true,
        createdAt: now,
      },
    ],
    activeTurnId: null,
  };
  await mirror.onSnapshotChanged(snapshot, {
    id: 'ws',
    name: 'ws',
    cwd: '/work',
    createdAt: now,
    updatedAt: now,
  });

  const rows = mirror
    .getProjectedEntries('chat-mirror')
    .flatMap((entry) =>
      entry.type === 'message' && entry.message.role === 'custom' ? [entry.message.details] : [],
    );
  assert.deepEqual(rows, [
    { toolCallId: 'tc-1', toolName: 'plan_app', reason: 'Approve plan?', desktopOnly: true },
    { toolCallId: 'tc-1', outcome: 'stopped', decision: 'rejected', stopped: true },
  ]);
});

test('POST /chats/:id/model forwards an explicit harness to setModel', async () => {
  const stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'host-model-harness-'));
  const created: Array<{ harness: HarnessId; fromHarness?: HarnessId }> = [];
  const disposed: HarnessId[] = [];
  const liveModels: string[] = [];
  const stub = (harnessId: HarnessId): HostHarness => ({
    name: harnessId,
    harnessId,
    listModels: async () => [],
    createSession: async (opts) => {
      created.push({ harness: harnessId, fromHarness: opts.handoff?.fromHarness });
      return {
        id: `${harnessId}-session`,
        runTurn: async () => ({ finalText: 'ok' }),
        steer: () => {},
        setModel: async (provider, id) => {
          liveModels.push(`${harnessId}:${provider}/${id}`);
        },
        dispose: async () => {
          disposed.push(harnessId);
        },
      };
    },
  });
  const claude = stub('claude');
  const engine = new HostEngine({
    hostId: 'h-model',
    stateDir,
    harness: claude,
    harnesses: { claude, codex: stub('codex') },
    enableHeadlessMcp: false,
  });
  const server = await startHostHttpServer({ controller: engine });
  try {
    const workspace = await engine.addWorkspace({ cwd: stateDir });
    const chat = await engine.createChat({ workspaceId: workspace.id, title: 'Switch' });
    const idle = () =>
      until(async () => {
        const snapshot = await engine.getChatSnapshot(chat.id);
        return snapshot?.activeTurnId === null && snapshot.chat.status === 'idle' && snapshot;
      });
    await engine.prompt(chat.id, { text: 'first' });
    await idle();

    const res = await fetch(`${server.baseUrl}/chats/${chat.id}/model`, {
      method: 'POST',
      headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'openai', id: 'gpt-6-codex', harness: 'codex' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(disposed, ['claude']);
    assert.deepEqual(liveModels, []);

    await engine.prompt(chat.id, { text: 'second' });
    const snapshot = await idle();
    assert.equal(snapshot.chat.harness, 'codex');
    assert.deepEqual(snapshot.chat.model, { provider: 'openai', id: 'gpt-6-codex' });
    assert.deepEqual(created, [
      { harness: 'claude', fromHarness: undefined },
      { harness: 'codex', fromHarness: 'claude' },
    ]);
  } finally {
    await server.close();
    await engine.dispose();
    await fs.rm(stateDir, { recursive: true, force: true });
  }
});
