import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { ExternalSessionRef } from '../../src/contracts.js';
import {
  createAcpDriver,
  createAntigravityDriver,
  detectAntigravityExecutorError,
  formatUnifiedDiff,
  mapThinkingLevelToOption,
  parseAntigravityModelsOutput,
  probeAntigravityCliModels,
} from '../../src/drivers/drivers/acp-driver.js';
import { AcpRpcClient, AcpRpcError } from '../../src/drivers/drivers/acp-rpc.js';
import type {
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverContextUsage,
  DriverTurnCallbacks,
  DriverUsage,
} from '../../src/drivers/types.js';

// Self-contained mock ACP v1 stdio server script configurable via env vars.
const MOCK_ACP_SERVER_SOURCE = String.raw`
import readline from 'node:readline';

const mode = process.env.MOCK_ACP_MODE ?? 'antigravity';
const failResume = process.env.MOCK_ACP_FAIL_RESUME === '1';
const omitResumeSessionId = process.env.MOCK_ACP_OMIT_RESUME_ID === '1';
const disableImages = process.env.MOCK_ACP_DISABLE_IMAGES === '1';
const modeViaConfigOnly = process.env.MOCK_ACP_MODE_CONFIG_ONLY === '1';
const bothModes = process.env.MOCK_ACP_BOTH_MODES === '1';
const rejectAutoMode = process.env.MOCK_ACP_REJECT_AUTO_MODE === '1';
const noAutoMode = process.env.MOCK_ACP_NO_AUTO_MODE === '1';
const ignoreSigterm = process.env.MOCK_ACP_IGNORE_SIGTERM === '1';
const emitStderrBytes = Number(process.env.MOCK_ACP_STDERR_BYTES ?? '0');

if (ignoreSigterm) {
  // Keep process alive on stdin EOF and ignore SIGTERM to test SIGKILL escalation.
  setInterval(() => {}, 10_000);
  process.on('SIGTERM', () => {});
}

if (emitStderrBytes > 0) {
  const payload = 'X'.repeat(emitStderrBytes - 10) + 'TAIL_END!\n';
  process.stderr.write(payload);
}

let seq = 1;
let reqId = 1000;
const pendingClientReqs = new Map();
const state = {
  initParams: null,
  sessions: new Map(),
  configHistory: [],
  modeHistory: [],
  promptsBySession: new Map(),
  cancelledSessions: [],
  closedSessions: [],
  activePromptResolvers: new Map(),
};

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  send({ jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } });
}

function notify(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

function requestClient(method, params) {
  const id = reqId++;
  return new Promise((resolve, reject) => {
    pendingClientReqs.set(id, { resolve, reject });
    send({ jsonrpc: '2.0', id, method, params });
  });
}

function buildConfigOptions(currentModel = 'gemini-4-neon', currentThought = 'high', currentMode = 'default') {
  const opts = [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: currentModel,
      options: [
        { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
        { value: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
      ],
    },
    {
      id: 'thought_level',
      name: 'Thinking Level',
      category: 'thought_level',
      type: 'select',
      currentValue: currentThought,
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' },
        { value: 'xhigh', name: 'Extra' },
      ],
    },
  ];
  if (modeViaConfigOnly || bothModes) {
    opts.push({
      id: 'mode',
      name: 'Mode',
      category: 'mode',
      type: 'select',
      currentValue: currentMode,
      options: [
        { value: 'default', name: 'Default' },
        { value: 'accept-edits', name: 'Accept edits' },
        { value: 'auto', name: 'Auto' },
      ],
    });
  }
  return opts;
}

function buildCapabilities() {
  const base = {
    loadSession: true,
    promptCapabilities: { image: !disableImages, audio: false, embeddedContext: true },
    sessionCapabilities: {
      resume: {},
      close: {},
      additionalDirectories: {},
    },
    mcpCapabilities: { http: true },
  };
  if (mode === 'antigravity') {
    base._meta = {
      antigravity: {
        tier: true,
        systemPrompt: { append: true },
        turnUsage: true,
      },
    };
  } else if (mode === 'standard-system-prompt') {
    base.sessionCapabilities.systemPrompt = { mode: { append: true } };
  }
  return base;
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }

  // Response to server-initiated request
  if (msg.id !== undefined && msg.method === undefined) {
    const pending = pendingClientReqs.get(msg.id);
    if (pending) {
      pendingClientReqs.delete(msg.id);
      if (msg.error) pending.reject(msg.error);
      else pending.resolve(msg.result);
    }
    return;
  }

  const { id, method, params = {} } = msg;

  try {
    if (method === 'initialize') {
      state.initParams = params;
      sendResult(id, {
        protocolVersion: 1,
        agentInfo: { name: 'Mock ACP Server', version: '1.5.32-mock' },
        agentCapabilities: buildCapabilities(),
        authMethods: [
          { id: 'oauth-personal', name: 'Continue with Google' },
          { id: 'terminal-login', name: 'Terminal login', type: 'terminal', args: ['--login'] },
        ],
      });
      return;
    }

    if (method === 'session/new') {
      const sid = 'sess_' + seq++;
      state.sessions.set(sid, { params, kind: 'new', model: 'gemini-4-neon', thought: 'high', mode: 'default' });
      const res = {
        sessionId: sid,
        configOptions: buildConfigOptions(),
      };
      if (!modeViaConfigOnly) {
        const availableModes = [
          { id: 'default', name: 'Default' },
          { id: 'accept-edits', name: 'Accept edits' },
        ];
        if (!noAutoMode) {
          availableModes.push({ id: 'auto', name: 'Auto' });
        }
        res.modes = {
          currentModeId: 'default',
          availableModes,
        };
      }
      sendResult(id, res);
      return;
    }

    if (method === 'session/resume') {
      if (failResume) {
        sendError(id, -32002, 'Session not found');
        return;
      }
      const sid = params.sessionId;
      state.sessions.set(sid, { params, kind: 'resume', model: 'gemini-4-neon', thought: 'high', mode: 'default' });
      const res = {
        configOptions: buildConfigOptions(),
      };
      if (!omitResumeSessionId) {
        res.sessionId = sid;
      }
      sendResult(id, res);
      return;
    }

    if (method === 'session/set_config_option') {
      state.configHistory.push(params);
      const sess = state.sessions.get(params.sessionId);
      if (sess) {
        if (params.configId === 'model') sess.model = params.value;
        if (params.configId === 'thought_level') sess.thought = params.value;
        if (params.configId === 'mode') sess.mode = params.value;
      }
      sendResult(id, {
        configOptions: buildConfigOptions(sess?.model, sess?.thought, sess?.mode),
      });
      return;
    }

    if (method === 'session/set_mode') {
      if (modeViaConfigOnly) {
        sendError(id, -32601, 'Method not found');
        return;
      }
      if ((noAutoMode || rejectAutoMode) && params.modeId === 'auto') {
        sendError(id, -32602, 'Unsupported mode: auto');
        return;
      }
      state.modeHistory.push(params);
      const sess = state.sessions.get(params.sessionId);
      if (sess) sess.mode = params.modeId;
      sendResult(id, {});
      return;
    }

    if (method === 'session/close') {
      state.closedSessions.push(params.sessionId);
      sendResult(id, {});
      return;
    }

    if (method === 'session/cancel') {
      state.cancelledSessions.push(params.sessionId);
      const active = state.activePromptResolvers.get(params.sessionId);
      if (active && !active.hangOnCancel) {
        state.activePromptResolvers.delete(params.sessionId);
        active.finishCancelled();
      }
      return;
    }

    if (method === 'session/prompt') {
      const sid = params.sessionId;
      const prompts = state.promptsBySession.get(sid) ?? [];
      prompts.push(params.prompt);
      state.promptsBySession.set(sid, prompts);
      const firstText = params.prompt?.[0]?.text ?? '';

      // Special echo/debug command so tests can inspect received wire payloads
      if (firstText.includes('__INSPECT__')) {
        const sess = state.sessions.get(sid);
        const snapshot = {
          initParams: state.initParams,
          sessionOpen: sess,
          configHistory: state.configHistory,
          modeHistory: state.modeHistory,
          prompts,
          closedSessions: state.closedSessions,
        };
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: JSON.stringify(snapshot) },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__STREAM_ALL__')) {
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Plan: ' } },
        });
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'edit file.' } },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tc_1',
            title: 'edit_file',
            kind: 'edit',
            status: 'in_progress',
            rawInput: { path: 'src/app.ts' },
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_1',
            status: 'in_progress',
            content: [{ type: 'content', content: { type: 'text', text: 'writing...' } }],
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_1',
            status: 'completed',
            rawOutput: { ok: true },
            content: [
              {
                type: 'diff',
                path: 'src/app.ts',
                oldText: 'export const x = 1;\n',
                newText: 'export const x = 2;\n',
              },
            ],
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'usage_update',
            used: 4200,
            size: 1000000,
            cost: { amount: 0.015, currency: 'USD' },
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done ' } },
        });
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message', content: { type: 'text', text: 'updating!' } },
        });
        sendResult(id, {
          stopReason: 'end_turn',
          usage: {
            inputTokens: 1200,
            outputTokens: 300,
            cachedReadTokens: 400,
            thoughtTokens: 150,
            totalTokens: 1650,
          },
        });
        return;
      }

      if (firstText.includes('__LATE_TOOL_NAME__')) {
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tc_late_meta',
            kind: 'other',
            status: 'in_progress',
            rawInput: { name: 'crm' },
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_late_meta',
            status: 'in_progress',
            _meta: { toolName: 'mcp__constructive__plan_app' },
            content: [{ type: 'content', content: { type: 'text', text: 'planning...' } }],
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_late_meta',
            status: 'completed',
            rawOutput: { approved: true },
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'tc_late_title',
            kind: 'other',
            status: 'in_progress',
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'tool_call_update',
            toolCallId: 'tc_late_title',
            title: 'mcp__constructive__get_endpoints',
            status: 'completed',
            rawOutput: { endpoints: [] },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__PERMISSION_MCP__')) {
        const permRes = await requestClient('session/request_permission', {
          sessionId: sid,
          toolCall: {
            toolCallId: 'tc_mcp_perm',
            title: 'mcp__constructive__plan_app',
            kind: 'other',
            rawInput: { name: 'crm' },
          },
          options: [
            { optionId: 'opt_allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'opt_allow_always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'opt_reject_once', name: 'Reject', kind: 'reject_once' },
          ],
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'PERM:' + JSON.stringify(permRes) },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__PERMISSION_NO_ALLOW_OPT__')) {
        const permRes = await requestClient('session/request_permission', {
          sessionId: sid,
          toolCall: {
            toolCallId: 'tc_no_allow',
            title: 'Custom prompt without allow option',
            kind: 'other',
            rawInput: {},
          },
          options: [{ optionId: 'opt_reject_once', name: 'Reject', kind: 'reject_once' }],
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'PERM:' + JSON.stringify(permRes) },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__PERMISSION_ALLOW__') || firstText.includes('__PERMISSION_DENY__')) {
        const permRes = await requestClient('session/request_permission', {
          sessionId: sid,
          toolCall: {
            toolCallId: 'tc_perm',
            title: 'Run npm test',
            kind: 'execute',
            rawInput: { command: 'npm test' },
          },
          options: [
            { optionId: 'opt_allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'opt_allow_always', name: 'Allow always', kind: 'allow_always' },
            { optionId: 'opt_reject_once', name: 'Reject', kind: 'reject_once' },
          ],
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'PERM:' + JSON.stringify(permRes) },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__ELICIT__')) {
        const elicitRes = await requestClient('elicitation/create', {
          sessionId: sid,
          message: 'Select deploy target',
          requestedSchema: {
            type: 'object',
            properties: {
              env: {
                type: 'string',
                title: 'Environment',
                oneOf: [
                  { const: 'local', title: 'Local' },
                  { const: 'preview', title: 'Preview' },
                ],
              },
            },
            required: ['env'],
          },
        });
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'ELICIT:' + JSON.stringify(elicitRes) },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__EXECUTOR_ERROR__')) {
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: '⚠ agent executor error: invalid tool declaration' },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__CONNECTION_LOST__')) {
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Agent connection was lost while streaming.' },
          },
        });
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__REFUSAL__')) {
        notify('session/update', {
          sessionId: sid,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Quota exhausted' },
          },
        });
        sendResult(id, { stopReason: 'refusal' });
        return;
      }

      if (firstText.includes('__STEER_START__')) {
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'working...' } },
        });
        state.activePromptResolvers.set(sid, {
          hangOnCancel: false,
          onSteer: (steerText, steerId) => {
            notify('session/update', {
              sessionId: sid,
              update: {
                sessionUpdate: 'agent_message_chunk',
                content: { type: 'text', text: ' steered:' + steerText },
              },
            });
            sendResult(steerId, { stopReason: 'end_turn' });
            sendResult(id, { stopReason: 'end_turn' });
          },
          finishCancelled: () => sendResult(id, { stopReason: 'cancelled' }),
        });
        return;
      }

      // Concurrent steering prompt arrives while __STEER_START__ is active
      const active = state.activePromptResolvers.get(sid);
      if (active?.onSteer) {
        state.activePromptResolvers.delete(sid);
        active.onSteer(firstText, id);
        return;
      }

      if (firstText.includes('__WAIT_CANCEL__')) {
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'started' } },
        });
        state.activePromptResolvers.set(sid, {
          hangOnCancel: false,
          finishCancelled: () => sendResult(id, { stopReason: 'cancelled' }),
        });
        return;
      }

      if (firstText.includes('__HANG_CANCEL__')) {
        notify('session/update', {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hanging' } },
        });
        state.activePromptResolvers.set(sid, {
          hangOnCancel: true,
          finishCancelled: () => {},
        });
        return;
      }

      if (firstText.includes('__BIG_LINE__')) {
        // Trigger max line guard in AcpRpcClient test
        process.stdout.write('{"jsonrpc":"2.0","method":"session/update","params":{"blob":"' + 'A'.repeat(2048) + '"}}\n');
        sendResult(id, { stopReason: 'end_turn' });
        return;
      }

      if (firstText.includes('__CRASH__')) {
        process.stderr.write('fatal mock crash\n');
        process.exit(42);
      }

      notify('session/update', {
        sessionId: sid,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'echo:' + firstText },
        },
      });
      sendResult(id, { stopReason: 'end_turn' });
      return;
    }

    if (id !== undefined) {
      sendError(id, -32601, 'Unknown method: ' + method);
    }
  } catch (err) {
    if (id !== undefined) {
      sendError(id, -32603, err instanceof Error ? err.message : String(err));
    }
  }
});
`;

function createCallbacks(overrides: Partial<DriverTurnCallbacks> = {}): {
  callbacks: DriverTurnCallbacks;
  textDeltas: string[];
  thinkingDeltas: string[];
  toolStarts: Array<{ id: string; name: string; input: unknown }>;
  toolUpdates: Array<{ id: string; name: string; partialResult: unknown }>;
  toolEnds: Array<{ id: string; name?: string; output: unknown; isError?: boolean; diff?: string }>;
  diffs: Array<{ path?: string; unifiedDiff: string }>;
  contextUsages: DriverContextUsage[];
  usages: DriverUsage[];
  sessionRefs: ExternalSessionRef[];
  approvals: DriverApprovalRequest[];
} {
  const textDeltas: string[] = [];
  const thinkingDeltas: string[] = [];
  const toolStarts: Array<{ id: string; name: string; input: unknown }> = [];
  const toolUpdates: Array<{ id: string; name: string; partialResult: unknown }> = [];
  const toolEnds: Array<{
    id: string;
    name?: string;
    output: unknown;
    isError?: boolean;
    diff?: string;
  }> = [];
  const diffs: Array<{ path?: string; unifiedDiff: string }> = [];
  const contextUsages: DriverContextUsage[] = [];
  const usages: DriverUsage[] = [];
  const sessionRefs: ExternalSessionRef[] = [];
  const approvals: DriverApprovalRequest[] = [];

  const callbacks: DriverTurnCallbacks = {
    onTextDelta(delta) {
      textDeltas.push(delta);
    },
    onThinkingDelta(delta) {
      thinkingDeltas.push(delta);
    },
    onToolStart(tool) {
      toolStarts.push(tool);
    },
    onToolUpdate(update) {
      toolUpdates.push(update);
    },
    onToolEnd(result) {
      toolEnds.push(result);
    },
    onDiff(diff) {
      diffs.push(diff);
    },
    onContextUsage(usage) {
      contextUsages.push(usage);
    },
    onUsage(usage) {
      usages.push(usage);
    },
    onSessionRef(ref) {
      sessionRefs.push(ref);
    },
    async requestApproval(req): Promise<DriverApprovalDecision> {
      approvals.push(req);
      if (overrides.requestApproval) {
        return overrides.requestApproval(req);
      }
      return { approved: true, scope: 'once' };
    },
    ...overrides,
  };

  return {
    callbacks,
    textDeltas,
    thinkingDeltas,
    toolStarts,
    toolUpdates,
    toolEnds,
    diffs,
    contextUsages,
    usages,
    sessionRefs,
    approvals,
  };
}

let tempDir: string;
let mockServerPath: string;

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'constructive-acp-test-'));
  mockServerPath = path.join(tempDir, 'mock-acp-server.mjs');
  await writeFile(mockServerPath, MOCK_ACP_SERVER_SOURCE, 'utf8');
});

afterAll(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe('AcpRpcClient', () => {
  test('enforces max stderr tail buffer (8 KiB) and cleans up on SIGTERM-ignoring process via SIGKILL', async () => {
    const rpc = AcpRpcClient.spawn(process.execPath, [mockServerPath], {
      env: {
        ...process.env,
        MOCK_ACP_IGNORE_SIGTERM: '1',
        MOCK_ACP_STDERR_BYTES: String(16 * 1024),
      },
      maxStderrBytes: 8 * 1024,
      closeGraceMs: 120,
    });

    const init = await rpc.request<{ protocolVersion: number }>('initialize', {
      protocolVersion: 1,
    });
    assert.equal(init.protocolVersion, 1);

    // Wait briefly for stderr pipe flush
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(Buffer.byteLength(rpc.stderr, 'utf8') <= 8 * 1024);
    assert.ok(rpc.stderr.endsWith('TAIL_END!\n'));

    const t0 = Date.now();
    await rpc.close();
    const elapsed = Date.now() - t0;
    assert.ok(elapsed >= 100, `expected SIGTERM grace before SIGKILL, got ${elapsed}ms`);
    assert.equal(rpc.isClosed, true);
  });

  test('enforces max line byte guard and rejects pending RPCs on process crash', async () => {
    const rpc = AcpRpcClient.spawn(process.execPath, [mockServerPath], {
      maxLineBytes: 1024,
    });

    await rpc.request('initialize', { protocolVersion: 1 });
    const opened = await rpc.request<{ sessionId: string }>('session/new', {
      cwd: tempDir,
      mcpServers: [],
    });

    await assert.rejects(
      rpc.request('session/prompt', {
        sessionId: opened.sessionId,
        prompt: [{ type: 'text', text: '__BIG_LINE__' }],
      }),
      (err: unknown) => err instanceof AcpRpcError && err.message.includes('exceeded maximum size'),
    );
    await rpc.close();

    // Also test unexpected child exit rejects pending RPC with stderr context
    const rpc2 = AcpRpcClient.spawn(process.execPath, [mockServerPath]);
    await rpc2.request('initialize', { protocolVersion: 1 });
    const opened2 = await rpc2.request<{ sessionId: string }>('session/new', {
      cwd: tempDir,
      mcpServers: [],
    });
    await assert.rejects(
      rpc2.request('session/prompt', {
        sessionId: opened2.sessionId,
        prompt: [{ type: 'text', text: '__CRASH__' }],
      }),
      (err: unknown) =>
        err instanceof AcpRpcError &&
        err.message.includes('exited with code 42') &&
        err.message.includes('fatal mock crash'),
    );
    await rpc2.close();
  });

  test('enforces per-request timeout', async () => {
    const rpc = AcpRpcClient.spawn(process.execPath, [mockServerPath]);
    await rpc.request('initialize', { protocolVersion: 1 });
    const opened = await rpc.request<{ sessionId: string }>('session/new', {
      cwd: tempDir,
      mcpServers: [],
    });

    await assert.rejects(
      rpc.request(
        'session/prompt',
        { sessionId: opened.sessionId, prompt: [{ type: 'text', text: '__WAIT_CANCEL__' }] },
        { timeoutMs: 80 },
      ),
      (err: unknown) => err instanceof AcpRpcError && err.message.includes('timed out'),
    );
    await rpc.close();
  });
});

describe('ACP driver helpers', () => {
  test('mapThinkingLevelToOption maps off..max cleanly across available options', () => {
    const choices = [
      { value: 'low', name: 'Low' },
      { value: 'medium', name: 'Medium' },
      { value: 'high', name: 'High' },
      { value: 'xhigh', name: 'Extra' },
    ];
    assert.equal(mapThinkingLevelToOption('max', choices), 'xhigh');
    assert.equal(mapThinkingLevelToOption('xhigh', choices), 'xhigh');
    assert.equal(mapThinkingLevelToOption('minimal', choices), 'low');
    assert.equal(mapThinkingLevelToOption('off', choices), undefined);
    assert.equal(
      mapThinkingLevelToOption('off', [{ value: 'none', name: 'None' }, ...choices]),
      'none',
    );
  });

  test('detectAntigravityExecutorError identifies silent proxy/executor errors', () => {
    assert.ok(detectAntigravityExecutorError('⚠ agent executor error: bad schema'));
    assert.ok(detectAntigravityExecutorError('Agent connection was lost unexpectedly'));
    assert.ok(detectAntigravityExecutorError('Agent execution error: HTTP 502'));
    assert.equal(detectAntigravityExecutorError('All tests passed.'), undefined);
  });

  test('formatUnifiedDiff creates readable unified diff hunks', () => {
    const diff = formatUnifiedDiff('src/a.ts', 'const a = 1;\n', 'const a = 2;\n');
    assert.ok(diff.includes('--- a/src/a.ts'));
    assert.ok(diff.includes('+++ b/src/a.ts'));
    assert.ok(diff.includes('-const a = 1;'));
    assert.ok(diff.includes('+const a = 2;'));
  });

  test('parseAntigravityModelsOutput strips ANSI/spinners and collapses effort suffixes to ACP base family IDs', () => {
    const esc = String.fromCharCode(0x1b);
    const sampleStdout = [
      `${esc}[?25l⠋ Fetching available models...\r${esc}[2K⠙ Fetching available models...\r${esc}[2K${esc}[?25h`,
      'Fetching available models...',
      'MODEL                         NAME',
      '----------------------------  -------------------------',
      `${esc}[1mgemini-4-neon-high${esc}[0m\tGemini Neon (High)`,
      'gemini-4-neon-xhigh           Gemini Neon (XHigh)',
      'gemini-4-neon-medium          Gemini Neon (Medium)',
      'gemini-4-neon-low             Gemini Neon (Low)',
      'gemini-helium-high            Gemini Helium (High)',
      'gemini-pro-orchestrator-neon  Orchestrator (Neon)',
      'gemini-pro-orchestrator       Orchestrator (Carbon)',
      'claude-opus-5-5-low\tClaude Opus 5.5 (Low)',
      'claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)',
      'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
      'claude-sonnet-5-5-high        Claude Sonnet 5.5 (High)',
    ].join('\r\n');

    const models = parseAntigravityModelsOutput(sampleStdout);
    assert.deepEqual(
      models.map((m) => ({
        id: m.id,
        name: m.name,
        provider: m.provider,
        harness: m.harness,
        harnessName: m.harnessName,
        supportsImages: m.supportsImages,
        contextWindow: m.contextWindow,
      })),
      [
        {
          id: 'gemini-4-neon',
          name: 'Gemini Neon',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 1_000_000,
        },
        {
          id: 'gemini-helium',
          name: 'Gemini Helium',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 1_000_000,
        },
        {
          id: 'gemini-pro-orchestrator-neon',
          name: 'Orchestrator (Neon)',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 1_000_000,
        },
        {
          id: 'gemini-pro-orchestrator',
          name: 'Orchestrator (Carbon)',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 1_000_000,
        },
        {
          id: 'claude-opus-5-5',
          name: 'Claude Opus 5.5',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 200_000,
        },
        {
          id: 'claude-sonnet-5-5',
          name: 'Claude Sonnet 5.5',
          provider: 'harness:antigravity',
          harness: 'antigravity',
          harnessName: 'Antigravity',
          supportsImages: true,
          contextWindow: 200_000,
        },
      ],
    );

    // Inline spinner overwrite immediately before first row parses cleanly.
    const inlineSpinner = `⠋ Loading...\r${esc}[2Kgemini-helium-xhigh\tGemini Helium (Extra High)\n`;
    const inlineParsed = parseAntigravityModelsOutput(inlineSpinner);
    assert.deepEqual(
      inlineParsed.map((m) => ({ id: m.id, name: m.name })),
      [{ id: 'gemini-helium', name: 'Gemini Helium' }],
    );

    // Non-model error/status output returns empty list.
    assert.deepEqual(
      parseAntigravityModelsOutput('Fetching available models...\nNot logged in.\n'),
      [],
    );

    // Double-CR line endings (\r\r\n), trailing EOF \r, standalone non-effort `-max`, and duplicate IDs.
    const edgeCaseStdout =
      'qwen-max\tQwen Max\r\r\n' +
      'gemini-helium-high\tGemini Helium (High)\r\r\n' +
      'gemini-helium-low\tGemini Helium (Low)\n' +
      'gemini-4-hydrogen-high\tGemini Hydrogen (High)\r';
    assert.deepEqual(
      parseAntigravityModelsOutput(edgeCaseStdout).map((m) => ({ id: m.id, name: m.name })),
      [
        { id: 'qwen-max', name: 'Qwen Max' },
        { id: 'gemini-helium', name: 'Gemini Helium' },
        { id: 'gemini-4-hydrogen', name: 'Gemini Hydrogen' },
      ],
    );
  });
});

describe('createAcpDriver & createAntigravityDriver', () => {
  test('probe() reports not_installed for missing binary and fallback models when unprobed', async () => {
    const driver = createAntigravityDriver({
      binaryPath: path.join(tempDir, 'definitely-missing-agy'),
    });
    const status = await driver.probe();
    assert.equal(status.id, 'antigravity');
    assert.equal(status.name, 'Antigravity');
    assert.equal(status.installed, false);
    assert.equal(status.authState, 'not_installed');

    const models = await driver.listModels();
    assert.ok(models.length >= 3);
    for (const m of models) {
      assert.equal(m.harness, 'antigravity');
      assert.equal(m.harnessName, 'Antigravity');
      assert.equal(m.provider, 'harness:antigravity');
    }
  });

  test('handshake, session/new, MCP eager config, _meta.antigravity.systemPrompt.append, handoff, and initial config options', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      hostMachineId: 'machine-1',
    });

    try {
      const session = await driver.createSession({
        chatId: 'chat-1',
        cwd: tempDir,
        model: { provider: 'harness:antigravity', id: 'claude-sonnet-5-5' },
        thinkingLevel: 'max',
        permissionMode: 'workspace',
        systemPromptAppend: 'Follow Constructive workspace conventions.',
        handoff: {
          fromHarness: 'claude',
          summaryText: 'Prior thread migrated auth schema.',
          messages: [{ role: 'user', text: 'Migrate auth schema' }],
          chars: 34,
          truncated: false,
        },
        mcpEndpoint: {
          name: 'constructive',
          url: 'http://127.0.0.1:43123/mcp/tok',
          token: 'secret-token',
          eager: true,
        },
        additionalDirs: ['/tmp/extra'],
      });

      const ref = session.getExternalSessionRef();
      assert.ok(ref);
      assert.equal(ref.harness, 'antigravity');
      assert.equal(ref.hostMachineId, 'machine-1');
      assert.ok(ref.sessionId.startsWith('sess_'));

      // listModels() now reflects server's configOptions[category === 'model']
      const models = await driver.listModels();
      assert.deepEqual(
        models.map((m) => m.id),
        ['gemini-4-neon', 'claude-sonnet-5-5'],
      );
      assert.equal(models[0].provider, 'harness:antigravity');

      const rec = createCallbacks();
      const result = await session.runTurn({
        turnId: 'turn-1',
        prompt: '__INSPECT__',
        images: [{ data: 'iVBORw0KGgo=', mimeType: 'image/png' }],
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });

      assert.equal(result.stopReason, 'stop');
      assert.equal(rec.sessionRefs.length, 1);
      assert.equal(rec.sessionRefs[0].sessionId, ref.sessionId);

      const inspected = JSON.parse(result.finalText);
      // Verify initialize handshake
      assert.equal(inspected.initParams.protocolVersion, 1);
      assert.deepEqual(inspected.initParams.clientCapabilities, {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        auth: { terminal: true },
        session: { notices: {} },
      });
      assert.equal(inspected.initParams.clientInfo.name, 'constructive');

      // Verify MCP server & Antigravity _meta (native tools NOT disabled!)
      const openParams = inspected.sessionOpen.params;
      assert.deepEqual(openParams.mcpServers, [
        {
          type: 'http',
          name: 'constructive',
          url: 'http://127.0.0.1:43123/mcp/tok',
          headers: [{ name: 'Authorization', value: 'Bearer secret-token' }],
          eager: true,
        },
      ]);
      assert.deepEqual(openParams._meta.antigravity.eagerMcpServers, ['constructive']);
      assert.equal(openParams._meta.antigravity.enabledTools, undefined);
      assert.equal(openParams._meta.disableBuiltInTools, undefined);

      // Verify combined systemPromptAppend + handoff delivered via _meta.antigravity.systemPrompt.append
      const appended: string = openParams._meta.antigravity.systemPrompt.append;
      assert.ok(appended.includes('Follow Constructive workspace conventions.'));
      assert.ok(appended.includes('Prior thread migrated auth schema.'));
      assert.deepEqual(openParams.additionalDirectories, ['/tmp/extra']);

      // Verify initial config options: model + thinkingLevel (max -> xhigh) + permissionMode (workspace -> accept-edits)
      assert.deepEqual(inspected.configHistory, [
        { sessionId: ref.sessionId, configId: 'model', value: 'claude-sonnet-5-5' },
        { sessionId: ref.sessionId, configId: 'thought_level', value: 'xhigh' },
      ]);
      assert.deepEqual(inspected.modeHistory, [
        { sessionId: ref.sessionId, modeId: 'accept-edits' },
      ]);

      // Verify prompt included image block because promptCapabilities.image === true
      assert.equal(inspected.prompts[0].length, 2);
      assert.equal(inspected.prompts[0][1].type, 'image');
      assert.equal(inspected.prompts[0][1].mimeType, 'image/png');

      await session.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('standard ACP systemPrompt delivery and fallback first-prompt prefix when unadvertised', async () => {
    // 1) Standard ACP `sessionCapabilities.systemPrompt`
    const stdDriver = createAcpDriver({
      id: 'acp:standard',
      command: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_MODE: 'standard-system-prompt', MOCK_ACP_MODE_CONFIG_ONLY: '1' },
    });
    try {
      const sess = await stdDriver.createSession({
        chatId: 'chat-std',
        cwd: tempDir,
        permissionMode: 'full',
        systemPromptAppend: 'Standard append instructions',
      });
      const rec = createCallbacks();
      const res = await sess.runTurn({
        turnId: 't1',
        prompt: '__INSPECT__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      const inspected = JSON.parse(res.finalText);
      assert.deepEqual(inspected.sessionOpen.params.systemPrompt, {
        mode: 'append',
        content: [{ type: 'text', text: 'Standard append instructions' }],
      });
      // Permission mode fell back to config option `mode` = `auto`
      assert.deepEqual(inspected.configHistory, [
        { sessionId: sess.id, configId: 'mode', value: 'auto' },
      ]);
      await sess.dispose();
    } finally {
      await stdDriver.dispose?.();
    }

    // 2) Generic ACP with neither systemPrompt capability -> first prompt prefix only + no images when disabled
    const plainDriver = createAcpDriver({
      id: 'acp:plain',
      command: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_MODE: 'plain', MOCK_ACP_DISABLE_IMAGES: '1' },
    });
    try {
      const sess = await plainDriver.createSession({
        chatId: 'chat-plain',
        cwd: tempDir,
        systemPromptAppend: 'Fallback instructions',
      });
      assert.equal(sess.capabilities.images, false);

      const rec1 = createCallbacks();
      const res1 = await sess.runTurn({
        turnId: 't1',
        prompt: '__INSPECT__',
        images: [{ data: 'AAAA', mimeType: 'image/png' }],
        signal: new AbortController().signal,
        callbacks: rec1.callbacks,
      });
      const inspected1 = JSON.parse(res1.finalText);
      assert.equal(inspected1.prompts[0].length, 1); // image omitted
      assert.ok(inspected1.prompts[0][0].text.includes('Fallback instructions'));
      assert.ok(inspected1.prompts[0][0].text.includes('__INSPECT__'));

      // Second turn must NOT repeat the prefix
      const rec2 = createCallbacks();
      const res2 = await sess.runTurn({
        turnId: 't2',
        prompt: 'second turn',
        signal: new AbortController().signal,
        callbacks: rec2.callbacks,
      });
      assert.equal(res2.finalText, 'echo:second turn');
      await sess.dispose();
    } finally {
      await plainDriver.dispose?.();
    }
  });

  test('session/resume succeeds (even when response omits sessionId) and falls back to session/new with handoff on error', async () => {
    // 1) Successful resume when server omits sessionId in response
    const resumeDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_OMIT_RESUME_ID: '1' },
    });
    try {
      const sess = await resumeDriver.createSession({
        chatId: 'chat-resume',
        cwd: tempDir,
        resumeRef: { harness: 'antigravity', sessionId: 'existing-native-id' },
        systemPromptAppend: 'Base rule',
        handoff: {
          fromHarness: 'antigravity',
          summaryText: 'Fallback handoff summary',
          messages: [],
          chars: 24,
          truncated: false,
        },
      });
      assert.equal(sess.getExternalSessionRef()?.sessionId, 'existing-native-id');
      const rec = createCallbacks();
      const res = await sess.runTurn({
        turnId: 't1',
        prompt: '__INSPECT__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      const inspected = JSON.parse(res.finalText);
      assert.equal(inspected.sessionOpen.kind, 'resume');
      // On successful resume, handoff summary is NOT injected unnecessarily
      assert.equal(inspected.sessionOpen.params._meta.antigravity.systemPrompt.append, 'Base rule');
      await sess.dispose();
    } finally {
      await resumeDriver.dispose?.();
    }

    // 2) Failed resume transparently falls back to session/new WITH handoff
    const fallbackDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_FAIL_RESUME: '1' },
    });
    try {
      const sess = await fallbackDriver.createSession({
        chatId: 'chat-fallback',
        cwd: tempDir,
        resumeRef: { harness: 'antigravity', sessionId: 'stale-session-id' },
        systemPromptAppend: 'Base rule',
        handoff: {
          fromHarness: 'antigravity',
          summaryText: 'Recovered transcript summary',
          messages: [],
          chars: 28,
          truncated: false,
        },
      });
      assert.notEqual(sess.getExternalSessionRef()?.sessionId, 'stale-session-id');
      assert.ok(sess.getExternalSessionRef()?.sessionId.startsWith('sess_'));

      const rec = createCallbacks();
      const res = await sess.runTurn({
        turnId: 't1',
        prompt: '__INSPECT__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      const inspected = JSON.parse(res.finalText);
      assert.equal(inspected.sessionOpen.kind, 'new');
      assert.ok(
        inspected.sessionOpen.params._meta.antigravity.systemPrompt.append.includes(
          'Recovered transcript summary',
        ),
      );
      await sess.dispose();
    } finally {
      await fallbackDriver.dispose?.();
    }
  });

  test('streams text, thoughts, tool start/update/end, inline diffs, context usage, and turn usage', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-stream', cwd: tempDir });
      const rec = createCallbacks();
      const res = await sess.runTurn({
        turnId: 'turn-stream',
        prompt: '__STREAM_ALL__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });

      assert.equal(res.stopReason, 'stop');
      assert.equal(res.finalText, 'Done updating!');
      assert.equal(res.finalThinking, 'Plan: edit file.');
      assert.deepEqual(rec.textDeltas, ['Done ', 'updating!']);
      assert.deepEqual(rec.thinkingDeltas, ['Plan: ', 'edit file.']);

      assert.equal(rec.toolStarts.length, 1);
      assert.deepEqual(rec.toolStarts[0], {
        id: 'tc_1',
        name: 'edit_file',
        input: { path: 'src/app.ts' },
      });
      assert.equal(rec.toolUpdates.length, 1);
      assert.equal(rec.toolUpdates[0].partialResult, 'writing...');

      assert.equal(rec.diffs.length, 1);
      assert.equal(rec.diffs[0].path, 'src/app.ts');
      assert.ok(rec.diffs[0].unifiedDiff.includes('-export const x = 1;'));
      assert.ok(rec.diffs[0].unifiedDiff.includes('+export const x = 2;'));

      assert.equal(rec.toolEnds.length, 1);
      assert.equal(rec.toolEnds[0].id, 'tc_1');
      assert.equal(rec.toolEnds[0].isError, false);
      assert.deepEqual(rec.toolEnds[0].output, { ok: true });
      assert.ok(rec.toolEnds[0].diff?.includes('+export const x = 2;'));

      assert.equal(rec.contextUsages.length, 1);
      assert.deepEqual(rec.contextUsages[0], {
        tokens: 4200,
        contextWindow: 1_000_000,
        percent: 0.4,
      });
      assert.deepEqual(sess.getContextUsage?.(), rec.contextUsages[0]);

      assert.ok(res.usage);
      assert.equal(res.usage.inputTokens, 1200);
      assert.equal(res.usage.outputTokens, 300);
      assert.equal(res.usage.cacheReadTokens, 400);
      assert.equal(res.usage.thinkingTokens, 150);
      assert.equal(res.usage.totalTokens, 1650);
      assert.equal(res.usage.costUsd, 0.015);

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('handles session/request_permission (allow_once, allow_always, reject_once, and guard denial)', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-perm', cwd: tempDir });

      // 1) Allow once
      const recOnce = createCallbacks({
        requestApproval: async () => ({ approved: true, scope: 'once' }),
      });
      const resOnce = await sess.runTurn({
        turnId: 't-once',
        prompt: '__PERMISSION_ALLOW__',
        signal: new AbortController().signal,
        callbacks: recOnce.callbacks,
      });
      assert.ok(resOnce.finalText.includes('"optionId":"opt_allow_once"'));

      // 2) Allow always (scope: 'session')
      const recAlways = createCallbacks({
        requestApproval: async () => ({ approved: true, scope: 'session' }),
      });
      const resAlways = await sess.runTurn({
        turnId: 't-always',
        prompt: '__PERMISSION_ALLOW__',
        signal: new AbortController().signal,
        callbacks: recAlways.callbacks,
      });
      assert.ok(resAlways.finalText.includes('"optionId":"opt_allow_always"'));

      // 3) Reject once
      const recDeny = createCallbacks({
        requestApproval: async () => ({ approved: false, reason: 'No shell' }),
      });
      const resDeny = await sess.runTurn({
        turnId: 't-deny',
        prompt: '__PERMISSION_DENY__',
        signal: new AbortController().signal,
        callbacks: recDeny.callbacks,
      });
      assert.ok(resDeny.finalText.includes('"optionId":"opt_reject_once"'));

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }

    // 4) Guard denial rejects without prompting user
    let promptCalled = false;
    const guardedDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      evaluateGuard: () => ({
        decision: 'deny',
        reason: 'Blocked by guardrail',
        violation: { ruleId: 'no-exec', category: 'hard-deny', message: 'Blocked' },
      }),
    });
    try {
      const sess = await guardedDriver.createSession({ chatId: 'chat-guard', cwd: tempDir });
      const rec = createCallbacks({
        requestApproval: async () => {
          promptCalled = true;
          return { approved: true };
        },
      });
      const res = await sess.runTurn({
        turnId: 't-guard',
        prompt: '__PERMISSION_ALLOW__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(promptCalled, false);
      assert.ok(res.finalText.includes('"optionId":"opt_reject_once"'));
      await sess.dispose();
    } finally {
      await guardedDriver.dispose?.();
    }
  });

  test('auto-approves session/request_permission in full mode (even without server auto mode), supports mid-session switching, enforces guardrails, and falls back when no allow option exists', async () => {
    // 1) Server without any native auto/bypass mode ID: `full` mode auto-approves MCP & command requests
    //    without calling requestApproval, while elicitations stay interactive and missing allow options fall back.
    const noAutoDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_NO_AUTO_MODE: '1' },
    });
    try {
      const fullSess = await noAutoDriver.createSession({
        chatId: 'chat-acp-full',
        cwd: tempDir,
        permissionMode: 'full',
      });

      const prompted: DriverApprovalRequest[] = [];
      const rec = createCallbacks({
        requestApproval: async (req) => {
          prompted.push(req);
          if (req.kind === 'question') {
            return { approved: true, answers: { env: 'Local' } };
          }
          return { approved: false, reason: 'Fallback prompt invoked' };
        },
      });

      const mcpRes = await fullSess.runTurn({
        turnId: 't-full-mcp',
        prompt: '__PERMISSION_MCP__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 0);
      assert.ok(mcpRes.finalText.includes('"optionId":"opt_allow_once"'));

      const cmdRes = await fullSess.runTurn({
        turnId: 't-full-cmd',
        prompt: '__PERMISSION_ALLOW__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 0);
      assert.ok(cmdRes.finalText.includes('"optionId":"opt_allow_once"'));

      // Elicitation questions remain interactive even in `full` mode.
      const elicitRes = await fullSess.runTurn({
        turnId: 't-full-elicit',
        prompt: '__ELICIT__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.deepEqual(
        prompted.map((r) => r.kind),
        ['question'],
      );
      assert.equal(elicitRes.finalText, 'ELICIT:{"action":"accept","content":{"env":"local"}}');

      // When no allow option exists in `options`, falls through safely to requestApproval.
      prompted.length = 0;
      const noAllowRes = await fullSess.runTurn({
        turnId: 't-full-no-allow',
        prompt: '__PERMISSION_NO_ALLOW_OPT__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 1);
      assert.ok(noAllowRes.finalText.includes('"optionId":"opt_reject_once"'));

      await fullSess.dispose();

      // 2) Mid-session switching: `ask` -> `full` activates auto-approval immediately; `full` -> `ask` restores prompting.
      const switchSess = await noAutoDriver.createSession({
        chatId: 'chat-acp-switch',
        cwd: tempDir,
        permissionMode: 'ask',
      });

      prompted.length = 0;
      const askBefore = await switchSess.runTurn({
        turnId: 't-sw-1',
        prompt: '__PERMISSION_MCP__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 1);
      assert.ok(askBefore.finalText.includes('"optionId":"opt_reject_once"'));

      await switchSess.setPermissionMode?.('full');
      prompted.length = 0;
      const fullMid = await switchSess.runTurn({
        turnId: 't-sw-2',
        prompt: '__PERMISSION_MCP__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 0);
      assert.ok(fullMid.finalText.includes('"optionId":"opt_allow_once"'));

      await switchSess.setPermissionMode?.('ask');
      prompted.length = 0;
      const askAfter = await switchSess.runTurn({
        turnId: 't-sw-3',
        prompt: '__PERMISSION_MCP__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted.length, 1);
      assert.ok(askAfter.finalText.includes('"optionId":"opt_reject_once"'));

      await switchSess.dispose();
    } finally {
      await noAutoDriver.dispose?.();
    }

    // 3) Guardrails STILL deny forbidden tool calls in `full` mode without prompting.
    let guardPromptCalled = false;
    const guardedFullDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_NO_AUTO_MODE: '1' },
      evaluateGuard: ({ toolName }) => {
        if (toolName.includes('npm test')) {
          return {
            decision: 'deny',
            reason: 'Blocked by guardrail in full mode',
            violation: { ruleId: 'hard-deny', category: 'hard-deny', message: 'Blocked' },
          };
        }
        return { decision: 'allow' };
      },
    });
    try {
      const sess = await guardedFullDriver.createSession({
        chatId: 'chat-acp-full-guard',
        cwd: tempDir,
        permissionMode: 'full',
      });
      const rec = createCallbacks({
        requestApproval: async () => {
          guardPromptCalled = true;
          return { approved: true };
        },
      });
      const res = await sess.runTurn({
        turnId: 't-full-guard',
        prompt: '__PERMISSION_ALLOW__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(guardPromptCalled, false);
      assert.ok(res.finalText.includes('"optionId":"opt_reject_once"'));
      await sess.dispose();
    } finally {
      await guardedFullDriver.dispose?.();
    }
  });

  test('downgrades server mode cleanly when both modes and configOptions expose mode, and does not poison full mode on RPC rejection', async () => {
    // 1) Server advertising BOTH `modes` and `configOptions[category=mode]`:
    //    `ask` -> `full` -> `ask` must send `session/set_mode` for both transitions.
    const bothDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_BOTH_MODES: '1' },
    });
    try {
      const sess = await bothDriver.createSession({
        chatId: 'chat-acp-both-modes',
        cwd: tempDir,
        permissionMode: 'ask',
      });
      await sess.setPermissionMode?.('full');
      await sess.setPermissionMode?.('ask');

      const inspectRes = await sess.runTurn({
        turnId: 't-inspect-modes',
        prompt: '__INSPECT__',
        signal: new AbortController().signal,
        callbacks: createCallbacks().callbacks,
      });
      const inspected = JSON.parse(inspectRes.finalText) as {
        modeHistory: Array<{ modeId: string }>;
      };
      assert.deepEqual(
        inspected.modeHistory.map((m) => m.modeId),
        ['auto', 'default'],
      );
      await sess.dispose();
    } finally {
      await bothDriver.dispose?.();
    }

    // 2) Rejected upgrade to `full` must NOT poison local `permissionMode` to `'full'`.
    const rejectDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_ACP_REJECT_AUTO_MODE: '1' },
    });
    try {
      const sess = await rejectDriver.createSession({
        chatId: 'chat-acp-reject-auto',
        cwd: tempDir,
        permissionMode: 'ask',
      });
      await assert.rejects(() => sess.setPermissionMode!('full'), /Unsupported mode: auto/);

      let prompted = 0;
      const rec = createCallbacks({
        requestApproval: async () => {
          prompted += 1;
          return { approved: false, reason: 'still in ask mode' };
        },
      });
      const res = await sess.runTurn({
        turnId: 't-after-reject',
        prompt: '__PERMISSION_MCP__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });
      assert.equal(prompted, 1);
      assert.ok(res.finalText.includes('"optionId":"opt_reject_once"'));
      await sess.dispose();
    } finally {
      await rejectDriver.dispose?.();
    }
  });

  test('handles ACP elicitation questions (accept & decline)', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-elicit', cwd: tempDir });

      let seenReq: DriverApprovalRequest | undefined;
      const recAccept = createCallbacks({
        requestApproval: async (req) => {
          seenReq = req;
          return { approved: true, answers: { env: 'Preview' } };
        },
      });
      const resAccept = await sess.runTurn({
        turnId: 't-elicit-1',
        prompt: '__ELICIT__',
        signal: new AbortController().signal,
        callbacks: recAccept.callbacks,
      });
      assert.equal(seenReq?.kind, 'question');
      assert.equal(seenReq?.questions?.[0].id, 'env');
      assert.deepEqual(seenReq?.questions?.[0].options, [
        { label: 'Local', description: undefined },
        { label: 'Preview', description: undefined },
      ]);
      // Mapped display label 'Preview' back to const 'preview'
      assert.equal(resAccept.finalText, 'ELICIT:{"action":"accept","content":{"env":"preview"}}');

      const recDecline = createCallbacks({
        requestApproval: async () => ({ approved: false }),
      });
      const resDecline = await sess.runTurn({
        turnId: 't-elicit-2',
        prompt: '__ELICIT__',
        signal: new AbortController().signal,
        callbacks: recDecline.callbacks,
      });
      assert.equal(resDecline.finalText, 'ELICIT:{"action":"decline"}');

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('surfaces Antigravity silent executor errors and stopReason refusal cleanly', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-err', cwd: tempDir });

      const r1 = await sess.runTurn({
        turnId: 't-err-1',
        prompt: '__EXECUTOR_ERROR__',
        signal: new AbortController().signal,
        callbacks: createCallbacks().callbacks,
      });
      assert.equal(r1.stopReason, 'error');
      assert.ok(r1.errorMessage?.includes('agent executor error'));

      const r2 = await sess.runTurn({
        turnId: 't-err-2',
        prompt: '__CONNECTION_LOST__',
        signal: new AbortController().signal,
        callbacks: createCallbacks().callbacks,
      });
      assert.equal(r2.stopReason, 'error');
      assert.ok(r2.errorMessage?.includes('Agent connection was lost'));

      const r3 = await sess.runTurn({
        turnId: 't-err-3',
        prompt: '__REFUSAL__',
        signal: new AbortController().signal,
        callbacks: createCallbacks().callbacks,
      });
      assert.equal(r3.stopReason, 'refusal');
      assert.equal(r3.errorMessage, 'Quota exhausted');

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('supports mid-turn steering via concurrent session/prompt', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-steer', cwd: tempDir });
      assert.equal(sess.steer('idle steer'), false);

      let steered = false;
      const rec = createCallbacks({
        onTextDelta(delta) {
          if (delta.includes('working') && !steered) {
            steered = true;
            assert.equal(sess.steer('focus on tests'), true);
          }
        },
      });

      const res = await sess.runTurn({
        turnId: 't-steer',
        prompt: '__STEER_START__',
        signal: new AbortController().signal,
        callbacks: rec.callbacks,
      });

      assert.equal(steered, true);
      assert.equal(res.stopReason, 'stop');
      assert.equal(res.finalText, 'working... steered:focus on tests');

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('cancels via AbortSignal (session/cancel) and settles hung cancels after cancelSettleMs', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      cancelSettleMs: 150,
    });

    try {
      const sess = await driver.createSession({ chatId: 'chat-cancel', cwd: tempDir });

      // 1) Cooperative cancel
      const ac1 = new AbortController();
      const rec1 = createCallbacks({
        onTextDelta(delta) {
          if (delta === 'started') ac1.abort();
        },
      });
      const r1 = await sess.runTurn({
        turnId: 't-cancel-1',
        prompt: '__WAIT_CANCEL__',
        signal: ac1.signal,
        callbacks: rec1.callbacks,
      });
      assert.equal(r1.stopReason, 'aborted');
      assert.equal(r1.finalText, 'started');

      // 2) Hung server ignores session/cancel -> settles after cancelSettleMs (~150ms)
      const ac2 = new AbortController();
      const rec2 = createCallbacks({
        onTextDelta(delta) {
          if (delta === 'hanging') ac2.abort();
        },
      });
      const t0 = Date.now();
      const r2 = await sess.runTurn({
        turnId: 't-cancel-2',
        prompt: '__HANG_CANCEL__',
        signal: ac2.signal,
        callbacks: rec2.callbacks,
      });
      const elapsed = Date.now() - t0;
      assert.equal(r2.stopReason, 'aborted');
      assert.ok(elapsed >= 120 && elapsed < 1_500, `expected bounded settle, got ${elapsed}ms`);

      // Session remains usable for subsequent turns
      const r3 = await sess.runTurn({
        turnId: 't-after-hang',
        prompt: 'hello again',
        signal: new AbortController().signal,
        callbacks: createCallbacks().callbacks,
      });
      assert.equal(r3.stopReason, 'stop');
      assert.equal(r3.finalText, 'echo:hello again');

      await sess.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

  test('probe() caches Antigravity live models, bypasses cache on { force: true }, and falls back on error/timeout', async () => {
    let probeCalls = 0;
    let mode: 'v1' | 'v2' | 'throw' = 'v1';

    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeModels: async () => {
        probeCalls += 1;
        if (mode === 'throw') {
          throw new Error('agy models failed');
        }
        if (mode === 'v1') {
          return [
            {
              provider: 'harness:antigravity',
              id: 'gemini-helium',
              name: 'Gemini Helium',
              harness: 'antigravity',
              harnessName: 'Antigravity',
              supportsImages: true,
              contextWindow: 1_000_000,
            },
          ];
        }
        return [
          {
            provider: 'harness:antigravity',
            id: 'gemini-pro-orchestrator-neon',
            name: 'Orchestrator (Neon)',
            harness: 'antigravity',
            harnessName: 'Antigravity',
            supportsImages: true,
            contextWindow: 1_000_000,
          },
        ];
      },
    });

    // 1. Initial probe discovers live models and caches them.
    const s1 = await driver.probe();
    assert.equal(s1.authState, 'ready');
    assert.equal(probeCalls, 1);
    assert.deepEqual(
      s1.models.map((m) => m.id),
      ['gemini-helium'],
    );

    // 2. Non-forced probe hits 5-min cache.
    mode = 'v2';
    const s2 = await driver.probe();
    assert.equal(probeCalls, 1);
    assert.deepEqual(
      s2.models.map((m) => m.id),
      ['gemini-helium'],
    );

    // 3. Forced probe bypasses cache and picks up fresh models.
    const s3 = await driver.probe({ force: true });
    assert.equal(probeCalls, 2);
    assert.deepEqual(
      s3.models.map((m) => m.id),
      ['gemini-pro-orchestrator-neon'],
    );

    // 4. Forced probe failure keeps prior models without throwing.
    mode = 'throw';
    const s4 = await driver.probe({ force: true });
    assert.equal(probeCalls, 3);
    assert.equal(s4.authState, 'ready');
    assert.deepEqual(
      s4.models.map((m) => m.id),
      ['gemini-pro-orchestrator-neon'],
    );

    // 5. Fallback to ANTIGRAVITY_FALLBACK_MODELS when initial probe throws.
    const fallbackDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeModels: async () => {
        throw new Error('offline');
      },
    });
    const fb = await fallbackDriver.probe();
    assert.equal(fb.authState, 'ready');
    assert.ok(fb.models.length >= 5);
    assert.ok(fb.models.some((m) => m.id === 'gemini-4-neon'));

    // 6. Hermetic fake `agy` executable verifies real `agy models` subprocess path + timeout fallback.
    if (process.platform !== 'win32') {
      const fakeAgyDir = await mkdtemp(path.join(tempDir, 'fake-agy-'));
      const fakeAgyPath = path.join(fakeAgyDir, 'agy');
      const fakeAgyScript = `#!/usr/bin/env node
const args = process.argv.slice(2);
const fakeMode = process.env.FAKE_AGY_MODE || 'ok';
if (args[0] === '--version') {
  process.stdout.write('1.6.1\\n');
  process.exit(0);
}
if (args[0] === 'login' && args[1] === '--status') {
  process.stdout.write('Logged in as tester@example.com\\n');
  process.exit(0);
}
if (args[0] === 'models') {
  if (fakeMode === 'hang') {
    setInterval(() => {}, 10_000);
    return;
  }
  if (fakeMode === 'error') {
    process.stderr.write('Failed to fetch models\\n');
    process.exit(1);
  }
  process.stderr.write('Fetching available models...\\n');
  process.stdout.write([
    'gemini-4-neon-high\\tGemini Neon (High)',
    'gemini-4-neon-low\\tGemini Neon (Low)',
    'gemini-helium-high\\tGemini Helium (High)',
    'gemini-pro-orchestrator-neon\\tOrchestrator (Neon)',
    'claude-sonnet-5-5-high\\tClaude Sonnet 5.5 (High)',
  ].join('\\n') + '\\n');
  process.exit(0);
}
process.exit(1);
`;
      await writeFile(fakeAgyPath, fakeAgyScript, 'utf8');
      await chmod(fakeAgyPath, 0o755);

      const cliDriver = createAntigravityDriver({
        binaryPath: fakeAgyPath,
        env: { FAKE_AGY_MODE: 'ok' },
      });
      const cliStatus = await cliDriver.probe();
      assert.equal(cliStatus.installed, true);
      assert.equal(cliStatus.version, '1.6.1');
      assert.equal(cliStatus.authState, 'ready');
      assert.deepEqual(
        cliStatus.models.map((m) => m.id),
        ['gemini-4-neon', 'gemini-helium', 'gemini-pro-orchestrator-neon', 'claude-sonnet-5-5'],
      );

      // Error mode falls back cleanly to ANTIGRAVITY_FALLBACK_MODELS.
      const errCliDriver = createAntigravityDriver({
        binaryPath: fakeAgyPath,
        env: { FAKE_AGY_MODE: 'error' },
      });
      const errStatus = await errCliDriver.probe();
      assert.equal(errStatus.authState, 'ready');
      assert.ok(errStatus.models.some((m) => m.id === 'gemini-4-neon'));
      assert.ok(!errStatus.models.some((m) => m.id === 'gemini-helium'));

      // Missing binary (ENOENT) returns undefined cleanly without throwing or leaking timers.
      const missingResult = await probeAntigravityCliModels({
        binaryPath: path.join(tempDir, 'no-such-agy-binary'),
        timeoutMs: 500,
      });
      assert.equal(missingResult, undefined);

      // Timeout kills hung subprocess cleanly within bounded duration.
      const t0 = Date.now();
      const timedOut = await probeAntigravityCliModels({
        binaryPath: fakeAgyPath,
        env: { FAKE_AGY_MODE: 'hang' },
        timeoutMs: 150,
        killGraceMs: 100,
      });
      const elapsed = Date.now() - t0;
      assert.equal(timedOut, undefined);
      assert.ok(elapsed < 2_000, `expected bounded timeout cleanup, got ${elapsed}ms`);

      // Subprocess waiting on stdin EOF finishes promptly instead of timing out.
      const stdinAgyPath = path.join(fakeAgyDir, 'agy-stdin');
      await writeFile(
        stdinAgyPath,
        `#!/usr/bin/env node
process.stdin.resume();
process.stdin.on('end', () => {
  process.stdout.write('gemini-helium-high\\tGemini Helium (High)\\n');
  process.exit(0);
});
`,
        'utf8',
      );
      await chmod(stdinAgyPath, 0o755);
      const stdinResult = await probeAntigravityCliModels({
        binaryPath: stdinAgyPath,
        timeoutMs: 1_500,
      });
      assert.deepEqual(
        stdinResult?.map((m) => m.id),
        ['gemini-helium'],
      );
    }

    // 7. createSession() before first probe() promotes live session models into the probe cache.
    let promotedProbeCalls = 0;
    const preSessionDriver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeModels: async () => {
        promotedProbeCalls += 1;
        return [
          {
            provider: 'harness:antigravity',
            id: 'gemini-helium',
            name: 'Gemini Helium',
            harness: 'antigravity',
            harnessName: 'Antigravity',
            supportsImages: true,
            contextWindow: 1_000_000,
          },
        ];
      },
    });
    try {
      const preSession = await preSessionDriver.createSession({
        chatId: 'chat-pre-probe',
        cwd: tempDir,
      });
      const firstProbe = await preSessionDriver.probe();
      assert.equal(promotedProbeCalls, 0);
      assert.deepEqual(
        firstProbe.models.map((m) => m.id),
        ['gemini-4-neon', 'claude-sonnet-5-5'],
      );
      const forcedAfterPre = await preSessionDriver.probe({ force: true });
      assert.equal(promotedProbeCalls, 1);
      assert.deepEqual(
        forcedAfterPre.models.map((m) => m.id),
        ['gemini-helium'],
      );
      await preSession.dispose();
    } finally {
      await preSessionDriver.dispose?.();
    }
  });

  test('refines late tool names from _meta.toolName and title on tool_call_update', async () => {
    const driver = createAntigravityDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    try {
      const session = await driver.createSession({
        chatId: 'chat-late-tool-name',
        cwd: tempDir,
      });

      const toolStarts: Array<{ id: string; name: string }> = [];
      const toolUpdates: Array<{ id: string; name: string }> = [];
      const toolEnds: Array<{ id: string; name?: string }> = [];

      await session.runTurn({
        turnId: 'turn-late',
        prompt: '__LATE_TOOL_NAME__',
        signal: new AbortController().signal,
        callbacks: {
          onThinkingDelta() {},
          onTextDelta() {},
          onToolStart(t) {
            toolStarts.push({ id: t.id, name: t.name });
          },
          onToolUpdate(u) {
            toolUpdates.push({ id: u.id, name: u.name });
          },
          onToolEnd(e) {
            toolEnds.push({ id: e.id, name: e.name });
          },
          async requestApproval() {
            return { approved: true };
          },
        },
      });

      assert.deepEqual(toolStarts, [
        { id: 'tc_late_meta', name: 'other' },
        { id: 'tc_late_title', name: 'other' },
      ]);
      assert.deepEqual(toolUpdates, [{ id: 'tc_late_meta', name: 'mcp__constructive__plan_app' }]);
      assert.deepEqual(toolEnds, [
        { id: 'tc_late_meta', name: 'mcp__constructive__plan_app' },
        { id: 'tc_late_title', name: 'mcp__constructive__get_endpoints' },
      ]);

      await session.dispose();
    } finally {
      await driver.dispose?.();
    }
  });

});
