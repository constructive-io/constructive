import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ExternalSessionRef } from '../../src/contracts.js';
import {
  type CodexModelRecord,
  createCodexDriver,
  mapCodexModelList,
  probeCodexCliModels,
} from '../../src/drivers/drivers/codex-driver.js';
import { CodexRpcClient, CodexRpcError } from '../../src/drivers/drivers/codex-rpc.js';
import type {
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverContextUsage,
  DriverTurnCallbacks,
  DriverUsage,
  LoopbackMcpTool,
} from '../../src/drivers/types.js';
import { until } from '../test-helpers.js';

// ---------------------------------------------------------------------------
// Mock `codex app-server` child process script (speaks headerless JSON-RPC
// without `"jsonrpc": "2.0"`, matching real `codex app-server` wire format)
// ---------------------------------------------------------------------------

const MOCK_CODEX_SERVER_SOURCE = String.raw`
import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
const state = {
  argv: process.argv.slice(2),
  envToken: process.env.CONSTRUCTIVE_MCP_TOKEN ?? null,
  initialized: false,
  initializeParams: null,
  threadStartCalls: [],
  threadResumeCalls: [],
  injectItemsCalls: [],
  steerCalls: [],
  interruptCalls: [],
  compactCalls: [],
  serverReplies: {},
  pendingServerRequests: new Map(),
  nextServerId: 5000,
  threadSeq: 0,
  turnSeq: 0,
  activeTurnId: null,
};

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function sendServerRequest(method, params) {
  const id = state.nextServerId++;
  return new Promise((resolve, reject) => {
    state.pendingServerRequests.set(id, { method, resolve, reject });
    // Intentionally omit "jsonrpc": "2.0" on the wire, like real codex app-server.
    send({ id, method, params });
  });
}

const scenario = process.env.MOCK_SCENARIO || 'full_flow';

rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }

  // Response from client to a server-initiated request
  if (!msg.method && (typeof msg.id === 'number' || typeof msg.id === 'string')) {
    const pending = state.pendingServerRequests.get(msg.id);
    if (pending) {
      state.pendingServerRequests.delete(msg.id);
      if (msg.error) pending.reject(msg.error);
      else pending.resolve(msg.result);
    }
    return;
  }

  if (msg.method === 'initialized') {
    state.initialized = true;
    return;
  }

  if (msg.method === 'initialize') {
    state.initializeParams = msg.params;
    // Omit "jsonrpc" to verify headerless JSON-RPC handling
    send({
      id: msg.id,
      result: {
        userAgent: 'codex-mock/0.177.3',
        codexHome: '/tmp/.codex',
        platformFamily: 'unix',
        platformOs: 'macos',
      },
    });
    return;
  }

  if (msg.method === 'model/list') {
    if (scenario === 'hang_models') {
      return;
    }
    if (scenario === 'error_models') {
      send({
        id: msg.id,
        error: { code: -32601, message: 'model/list unavailable' },
      });
      return;
    }
    if (scenario === 'looping_cursor') {
      send({
        id: msg.id,
        result: {
          data: [
            {
              id: 'gpt-6-luna',
              model: 'gpt-6-luna',
              displayName: 'GPT-6-Luna',
              hidden: false,
              isDefault: true,
              inputModalities: ['text', 'image'],
            },
          ],
          nextCursor: 'stuck-cursor',
        },
      });
      return;
    }
    if (scenario === 'paginated_models') {
      const cursor = msg.params?.cursor ?? null;
      if (!cursor) {
        send({
          id: msg.id,
          result: {
            data: [
              {
                id: 'gpt-5.6-luna',
                model: 'gpt-5.6-luna',
                displayName: 'GPT-5.6-Luna',
                hidden: false,
                isDefault: false,
                contextWindow: 272_000,
                inputModalities: ['text', 'image'],
              },
              {
                id: 'internal-hidden',
                model: 'internal-hidden',
                displayName: 'Hidden Model',
                hidden: true,
              },
            ],
            nextCursor: 'page-2',
          },
        });
      } else {
        send({
          id: msg.id,
          result: {
            data: [
              {
                id: 'gpt-5.6-luna',
                model: 'gpt-5.6-luna',
                displayName: 'GPT-5.6-Luna Duplicate',
                hidden: false,
              },
              {
                id: 'gpt-6-luna',
                model: 'gpt-6-luna',
                displayName: 'GPT-6-Luna',
                hidden: false,
                isDefault: true,
                inputModalities: ['text', 'image'],
              },
              {
                id: 'codex-text-only',
                model: 'codex-text-only',
                hidden: false,
                inputModalities: ['text'],
              },
            ],
            nextCursor: null,
          },
        });
      }
      return;
    }
    // Include "jsonrpc": "2.0" on one response to verify both forms work
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        data: [
          {
            id: 'gpt-5.4',
            model: 'gpt-5.4',
            displayName: 'GPT-5.4',
            hidden: false,
            inputModalities: ['text', 'image'],
          },
        ],
        nextCursor: null,
      },
    });
    return;
  }

  if (msg.method === 'thread/start') {
    state.threadStartCalls.push(msg.params);
    state.threadSeq += 1;
    const threadId = 'thr_' + state.threadSeq;
    send({
      id: msg.id,
      result: { thread: { id: threadId } },
    });
    return;
  }

  if (msg.method === 'thread/resume') {
    state.threadResumeCalls.push(msg.params);
    if (scenario === 'resume_fail') {
      send({
        id: msg.id,
        error: { code: -32600, message: 'Thread not found on disk' },
      });
      return;
    }
    send({
      id: msg.id,
      result: { thread: { id: msg.params.threadId } },
    });
    return;
  }

  if (msg.method === 'thread/inject_items') {
    state.injectItemsCalls.push(msg.params);
    if (scenario === 'inject_fail') {
      send({
        id: msg.id,
        error: { code: -32601, message: 'thread/inject_items unsupported' },
      });
      return;
    }
    send({ id: msg.id, result: {} });
    return;
  }

  if (msg.method === 'thread/compact/start') {
    state.compactCalls.push(msg.params);
    send({ id: msg.id, result: {} });
    return;
  }

  if (msg.method === 'turn/steer') {
    state.steerCalls.push(msg.params);
    send({ id: msg.id, result: { turnId: msg.params.expectedTurnId } });
    // Complete active steered turn
    const text = msg.params.input?.[0]?.text ?? '';
    send({
      method: 'item/agentMessage/delta',
      params: { threadId: msg.params.threadId, turnId: msg.params.expectedTurnId, itemId: 'am_steer', delta: 'Steered: ' + text },
    });
    send({
      method: 'turn/completed',
      params: { threadId: msg.params.threadId, turn: { id: msg.params.expectedTurnId, status: 'completed', error: null } },
    });
    state.activeTurnId = null;
    return;
  }

  if (msg.method === 'turn/interrupt') {
    state.interruptCalls.push(msg.params);
    send({ id: msg.id, result: {} });
    send({
      method: 'turn/completed',
      params: { threadId: msg.params.threadId, turn: { id: msg.params.turnId, status: 'interrupted', error: null } },
    });
    state.activeTurnId = null;
    return;
  }

  if (msg.method === 'turn/start') {
    state.turnSeq += 1;
    const turnId = 'turn_' + state.turnSeq;
    const threadId = msg.params.threadId;
    state.activeTurnId = turnId;
    send({ id: msg.id, result: { turn: { id: turnId } } });
    send({ method: 'turn/started', params: { threadId, turn: { id: turnId } } });

    const promptText = msg.params.input?.[0]?.text ?? '';

    if (promptText === 'INSPECT_STATE') {
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, itemId: 'am_state', delta: JSON.stringify(state) },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'TEST_MULTI_AGENT_MESSAGES') {
      send({
        method: 'item/started',
        params: { threadId, turnId, item: { type: 'agentMessage', id: 'am_1' } },
      });
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, itemId: 'am_1', delta: 'Checking workspace.' },
      });
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: { type: 'agentMessage', id: 'am_1', text: 'Checking workspace.' },
        },
      });
      send({
        method: 'item/started',
        params: { threadId, turnId, item: { type: 'agentMessage', id: 'am_2' } },
      });
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, itemId: 'am_2', delta: 'Done!' },
      });
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: { type: 'agentMessage', id: 'am_2', text: 'Done!' },
        },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'WAIT_FOR_STEER_OR_ABORT') {
      send({
        method: 'item/reasoning/summaryTextDelta',
        params: { threadId, turnId, itemId: 'r_wait', delta: 'Working...' },
      });
      return;
    }

    if (promptText === 'TEST_DYNAMIC_TOOL') {
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: { type: 'dynamicToolCall', id: 'dyn_1', tool: 'constructive_deploy', arguments: { env: 'staging' } },
        },
      });
      const dynRes = await sendServerRequest('item/tool/call', {
        threadId,
        turnId,
        callId: 'dyn_1',
        namespace: null,
        tool: 'constructive_deploy',
        arguments: { env: 'staging' },
      });
      state.serverReplies.dynamicTool = dynRes;
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: {
            type: 'dynamicToolCall',
            id: 'dyn_1',
            tool: 'constructive_deploy',
            arguments: { env: 'staging' },
            status: dynRes.success ? 'completed' : 'failed',
            contentItems: dynRes.contentItems,
            success: dynRes.success,
            durationMs: 12,
          },
        },
      });
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, itemId: 'am_dyn', delta: 'Deployed: ' + (dynRes.contentItems?.[0]?.text ?? '') },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'TEST_APPROVALS') {
      // 1. Command approval (will be approved for session)
      const cmdDecision = await sendServerRequest('item/commandExecution/requestApproval', {
        kind: 'command',
        threadId,
        turnId,
        itemId: 'cmd_1',
        startedAtMs: Date.now(),
        environmentId: null,
        command: 'pnpm test',
        cwd: '/repo',
      });
      // 2. Command blocked by guard (guard returns decline without prompting UI)
      const guardDecision = await sendServerRequest('item/commandExecution/requestApproval', {
        kind: 'command',
        threadId,
        turnId,
        itemId: 'cmd_env',
        startedAtMs: Date.now(),
        environmentId: null,
        command: 'cat .env',
        cwd: '/repo',
      });
      // 3. File change approval
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: {
            type: 'fileChange',
            id: 'fc_1',
            changes: [{ path: 'src/app.ts', kind: 'update', diff: '@@ -1 +1 @@\n-old\n+new' }],
            status: 'inProgress',
          },
        },
      });
      const fileDecision = await sendServerRequest('item/fileChange/requestApproval', {
        threadId,
        turnId,
        itemId: 'fc_1',
        startedAtMs: Date.now(),
        reason: 'Edit src/app.ts',
      });
      // 4. Permissions approval
      const permDecision = await sendServerRequest('item/permissions/requestApproval', {
        threadId,
        turnId,
        itemId: 'perm_1',
        environmentId: null,
        startedAtMs: Date.now(),
        cwd: '/repo',
        reason: 'Allow network access',
        permissions: { network: { enabled: true } },
      });
      // 5. User input question
      const inputDecision = await sendServerRequest('item/tool/requestUserInput', {
        threadId,
        turnId,
        itemId: 'q_1',
        isBlocking: true,
        autoResolutionMs: null,
        questions: [
          {
            id: 'framework',
            header: 'Framework',
            question: 'Pick a framework',
            isOther: true,
            isSecret: false,
            options: [
              { label: 'Next.js', description: 'React SSR' },
              { label: 'Vite', description: 'SPA' },
            ],
          },
        ],
      });
      // 6. MCP elicitation
      const elicitDecision = await sendServerRequest('mcpServer/elicitation/request', {
        threadId,
        turnId,
        serverName: 'billing',
        environmentId: null,
        mode: 'form',
        message: 'Confirm workspace slug',
        requestedSchema: { type: 'object', properties: { slug: { type: 'string' } } },
        _meta: null,
      });
      // 7. Partner ChatGPT token refresh
      const authRefresh = await sendServerRequest('account/chatgptAuthTokens/refresh', {
        reason: 'unauthorized',
        previousAccountId: 'acct_old',
      });

      const summary = {
        cmdDecision,
        guardDecision,
        fileDecision,
        permDecision,
        inputDecision,
        elicitDecision,
        authRefresh,
      };
      send({
        method: 'item/agentMessage/delta',
        params: { threadId, turnId, itemId: 'am_appr', delta: JSON.stringify(summary) },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'TEST_MID_TURN_YOLO_SWITCH') {
      // First approval prompts in ask mode; test switches session to full inside the callback.
      const firstCmd = await sendServerRequest('item/commandExecution/requestApproval', {
        threadId,
        turnId,
        itemId: 'cmd_mid_1',
        approvalId: 'appr_mid_1',
        command: 'echo first',
        cwd: '/repo',
      });
      // Subsequent command, file change, and permissions approvals in the same turn must auto-allow.
      const secondCmd = await sendServerRequest('item/commandExecution/requestApproval', {
        threadId,
        turnId,
        itemId: 'cmd_mid_2',
        approvalId: 'appr_mid_2',
        command: 'echo second',
        cwd: '/repo',
      });
      const fileAppr = await sendServerRequest('item/fileChange/requestApproval', {
        threadId,
        turnId,
        itemId: 'fc_mid_1',
        reason: 'Edit mid-turn',
        changes: [{ path: '/repo/a.ts', diff: '+1' }],
      });
      const permAppr = await sendServerRequest('item/permissions/requestApproval', {
        threadId,
        turnId,
        itemId: 'perm_mid_1',
        reason: 'Allow network',
        permissions: { network: { enabled: true } },
      });
      send({
        method: 'item/agentMessage/delta',
        params: {
          threadId,
          turnId,
          itemId: 'am_mid',
          delta: JSON.stringify({ firstCmd, secondCmd, fileAppr, permAppr }),
        },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'TEST_FULL_PERMISSIONS_APPROVAL') {
      const netPerm = await sendServerRequest('item/permissions/requestApproval', {
        threadId,
        turnId,
        itemId: 'perm_net',
        environmentId: null,
        startedAtMs: Date.now(),
        cwd: '/repo',
        reason: 'Allow network access',
        permissions: { network: { enabled: true } },
      });
      const envPerm = await sendServerRequest('item/permissions/requestApproval', {
        threadId,
        turnId,
        itemId: 'perm_env',
        environmentId: null,
        startedAtMs: Date.now(),
        cwd: '/repo',
        reason: 'Read .env file',
        permissions: { fileSystem: { read: ['/repo/.env'] } },
      });
      const inputDecision = await sendServerRequest('item/tool/requestUserInput', {
        threadId,
        turnId,
        itemId: 'q_full',
        isBlocking: true,
        autoResolutionMs: null,
        questions: [
          {
            id: 'target',
            header: 'Target',
            question: 'Choose target',
            isOther: true,
            isSecret: false,
            options: [{ label: 'Staging' }, { label: 'Prod' }],
          },
        ],
      });
      send({
        method: 'item/agentMessage/delta',
        params: {
          threadId,
          turnId,
          itemId: 'am_full_perm',
          delta: JSON.stringify({ netPerm, envPerm, inputDecision }),
        },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    if (promptText === 'TEST_FULL_MODE_GUARD') {
      // In full mode, Codex skips requestApproval and starts the command directly
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: {
            type: 'commandExecution',
            id: 'cmd_bad',
            command: 'cat .env',
            cwd: '/repo',
            status: 'inProgress',
          },
        },
      });
      return;
    }

    if (promptText === 'TEST_MCP_STRUCTURED') {
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_struct_1',
            server: 'constructive',
            tool: 'get_endpoints',
            arguments: {},
            status: 'inProgress',
          },
        },
      });
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_struct_1',
            server: 'constructive',
            tool: 'get_endpoints',
            arguments: {},
            status: 'completed',
            result: {
              content: [{ type: 'text', text: 'NAME ENDPOINT' }],
              structuredContent: {
                success: true,
                endpoints: [{ name: 'app', endpoint: 'http://127.0.0.1/graphql' }],
              },
            },
            error: null,
            durationMs: 12,
          },
        },
      });
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_plain_1',
            server: 'constructive',
            tool: 'ping',
            arguments: {},
            status: 'inProgress',
          },
        },
      });
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_plain_1',
            server: 'constructive',
            tool: 'ping',
            arguments: {},
            status: 'completed',
            result: { content: [{ type: 'text', text: 'pong' }] },
            error: null,
            durationMs: 5,
          },
        },
      });
      send({
        method: 'item/started',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_err_1',
            server: 'constructive',
            tool: 'render_variants',
            arguments: {},
            status: 'inProgress',
          },
        },
      });
      send({
        method: 'item/completed',
        params: {
          threadId,
          turnId,
          item: {
            type: 'mcpToolCall',
            id: 'mcp_err_1',
            server: 'constructive',
            tool: 'render_variants',
            arguments: {},
            status: 'completed',
            result: {
              isError: true,
              content: [{ type: 'text', text: 'Invalid variants payload' }],
            },
            error: null,
            durationMs: 7,
          },
        },
      });
      send({
        method: 'turn/completed',
        params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
      });
      state.activeTurnId = null;
      return;
    }

    // Default rich streaming flow
    send({
      method: 'item/reasoning/summaryTextDelta',
      params: { threadId, turnId, itemId: 'r_1', delta: 'Planning ', summaryIndex: 0 },
    });
    send({
      method: 'item/reasoning/textDelta',
      params: { threadId, turnId, itemId: 'r_1', delta: 'changes.', contentIndex: 0 },
    });
    send({
      method: 'item/started',
      params: {
        threadId,
        turnId,
        item: { type: 'commandExecution', id: 'cmd_run', command: 'echo hi', cwd: '/repo', status: 'inProgress' },
      },
    });
    send({
      method: 'item/commandExecution/outputDelta',
      params: { threadId, turnId, itemId: 'cmd_run', delta: 'hi\n' },
    });
    send({
      method: 'item/completed',
      params: {
        threadId,
        turnId,
        item: {
          type: 'commandExecution',
          id: 'cmd_run',
          command: 'echo hi',
          cwd: '/repo',
          status: 'completed',
          aggregatedOutput: 'hi\n',
          exitCode: 0,
          durationMs: 4,
        },
      },
    });
    send({
      method: 'item/started',
      params: {
        threadId,
        turnId,
        item: { type: 'mcpToolCall', id: 'mcp_1', server: 'constructive', tool: 'db_status', arguments: {}, status: 'inProgress' },
      },
    });
    send({
      method: 'item/completed',
      params: {
        threadId,
        turnId,
        item: { type: 'mcpToolCall', id: 'mcp_1', server: 'constructive', tool: 'db_status', arguments: {}, status: 'completed', result: { ok: true }, error: null, durationMs: 3 },
      },
    });
    send({
      method: 'item/started',
      params: {
        threadId,
        turnId,
        item: { type: 'collabAgentToolCall', id: 'col_1', tool: 'spawnAgent', status: 'inProgress', senderThreadId: threadId, receiverThreadIds: ['thr_sub'], prompt: 'audit', model: 'gpt-5.4' },
      },
    });
    send({
      method: 'item/completed',
      params: {
        threadId,
        turnId,
        item: { type: 'collabAgentToolCall', id: 'col_1', tool: 'spawnAgent', status: 'completed', senderThreadId: threadId, receiverThreadIds: ['thr_sub'], agentsStates: { thr_sub: { status: 'completed' } } },
      },
    });
    send({
      method: 'turn/diff/updated',
      params: { threadId, turnId, diff: '--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-1\n+2' },
    });
    send({
      method: 'thread/tokenUsage/updated',
      params: {
        threadId,
        turnId,
        tokenUsage: {
          total: { totalTokens: 8000, inputTokens: 6000, cachedInputTokens: 1000, cacheWriteInputTokens: 0, outputTokens: 1500, reasoningOutputTokens: 500 },
          last: { totalTokens: 2000, inputTokens: 1200, cachedInputTokens: 300, cacheWriteInputTokens: 0, outputTokens: 600, reasoningOutputTokens: 200 },
          modelContextWindow: 200000,
        },
      },
    });
    send({
      method: 'item/agentMessage/delta',
      params: { threadId, turnId, itemId: 'am_1', delta: 'All ' },
    });
    send({
      method: 'item/agentMessage/delta',
      params: { threadId, turnId, itemId: 'am_1', delta: 'done!' },
    });
    send({
      method: 'turn/completed',
      params: { threadId, turn: { id: turnId, status: 'completed', error: null } },
    });
    state.activeTurnId = null;
  }
});
`;

function makeCallbacks(overrides?: Partial<DriverTurnCallbacks>): {
  callbacks: DriverTurnCallbacks;
  textDeltas: string[];
  thinkingDeltas: string[];
  toolStarts: Array<{ id: string; name: string; input: unknown }>;
  toolUpdates: Array<{ id: string; name: string; partialResult: unknown }>;
  toolEnds: Array<{
    id: string;
    name?: string;
    output: unknown;
    details?: unknown;
    isError?: boolean;
    diff?: string;
  }>;
  diffs: Array<{ path?: string; unifiedDiff: string }>;
  usages: DriverUsage[];
  contextUsages: DriverContextUsage[];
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
    details?: unknown;
    isError?: boolean;
    diff?: string;
  }> = [];
  const diffs: Array<{ path?: string; unifiedDiff: string }> = [];
  const usages: DriverUsage[] = [];
  const contextUsages: DriverContextUsage[] = [];
  const sessionRefs: ExternalSessionRef[] = [];
  const approvals: DriverApprovalRequest[] = [];

  const callbacks: DriverTurnCallbacks = {
    onTextDelta: (d) => textDeltas.push(d),
    onThinkingDelta: (d) => thinkingDeltas.push(d),
    onToolStart: (t) => toolStarts.push(t),
    onToolUpdate: (u) => toolUpdates.push(u),
    onToolEnd: (r) => toolEnds.push(r),
    onDiff: (d) => diffs.push(d),
    onUsage: (u) => usages.push(u),
    onContextUsage: (c) => contextUsages.push(c),
    onSessionRef: (ref) => sessionRefs.push(ref),
    requestApproval: async (req): Promise<DriverApprovalDecision> => {
      approvals.push(req);
      return { approved: true };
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
    usages,
    contextUsages,
    sessionRefs,
    approvals,
  };
}

let tempDir = '';
let mockServerPath = '';

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'codex-driver-test-'));
  mockServerPath = join(tempDir, 'mock-codex-app-server.mjs');
  await writeFile(mockServerPath, MOCK_CODEX_SERVER_SOURCE, 'utf8');
});

afterAll(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

describe('CodexRpcClient', () => {
  it('handles headerless JSON-RPC responses, notifications, errors, stderr ring, and clean close', async () => {
    const rpc = CodexRpcClient.spawn({
      command: process.execPath,
      args: [mockServerPath],
      env: { ...process.env, MOCK_SCENARIO: 'resume_fail' },
    });

    const initRes = await rpc.request<{ userAgent: string }>('initialize', {
      clientInfo: { name: 'constructive', title: 'Constructive', version: '0.1.0' },
      capabilities: { experimentalApi: true, optOutNotificationMethods: [] },
    });
    assert.equal(initRes.userAgent, 'codex-mock/0.177.3');
    rpc.notify('initialized');

    // Also accepts responses carrying `"jsonrpc": "2.0"`
    const modelsRes = await rpc.request<{ data: Array<{ id: string }> }>('model/list', {});
    assert.equal(modelsRes.data[0].id, 'gpt-5.4');

    // Properly rejects with CodexRpcError on error response
    await assert.rejects(
      () => rpc.request('thread/resume', { threadId: 'missing' }),
      (err: unknown) => err instanceof CodexRpcError && err.code === -32600,
    );

    await rpc.close();
    assert.equal(rpc.isClosed, true);
  });
});

describe('CodexDriver', () => {
  it('performs handshake, thread/start, MCP -c overrides, streaming deltas, tools, diffs, and token usage', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeBinaryVersion: async () => '0.177.3',
      env: { OPENAI_API_KEY: 'sk-test' },
    });

    assert.equal(driver.id, 'codex');
    assert.equal(driver.name, 'Codex');

    const status = await driver.probe();
    assert.equal(status.installed, true);
    assert.equal(status.version, '0.177.3');
    assert.equal(status.authState, 'ready');
    assert.ok(status.complianceNote?.includes('Sign in with ChatGPT'));

    const session = await driver.createSession({
      chatId: 'chat-codex-1',
      cwd: tempDir,
      model: { provider: 'harness:codex', id: 'gpt-5.4' },
      permissionMode: 'workspace',
      systemPromptAppend: 'Follow Constructive workspace rules.',
      mcpEndpoint: {
        name: 'constructive',
        url: 'http://127.0.0.1:45555/mcp/secret',
        token: 'secret',
      },
      hostMachineId: 'host-codex',
    });

    const rec = makeCallbacks();
    const res = await session.runTurn({
      turnId: 't1',
      prompt: 'Run echo',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });

    assert.equal(res.stopReason, 'stop');
    assert.equal(res.finalText, 'All done!');
    assert.equal(res.finalThinking, 'Planning changes.');
    assert.deepEqual(rec.textDeltas, ['All ', 'done!']);
    assert.deepEqual(rec.thinkingDeltas, ['Planning ', 'changes.']);
    assert.equal(rec.toolStarts.length, 3);
    assert.deepEqual(
      rec.toolStarts.map((t) => t.name),
      ['commandExecution', 'constructive:db_status', 'collab:spawnAgent'],
    );
    assert.equal(rec.toolUpdates.length, 1);
    assert.equal(rec.toolUpdates[0].partialResult, 'hi\n');
    assert.equal(rec.toolEnds.length, 3);
    assert.equal(rec.diffs.length, 1);
    assert.ok(rec.diffs[0].unifiedDiff.includes('+2'));
    assert.equal(rec.usages[0].inputTokens, 1200);
    assert.equal(rec.usages[0].thinkingTokens, 200);
    assert.equal(rec.contextUsages[0].tokens, 8000);
    assert.equal(rec.contextUsages[0].contextWindow, 200_000);
    assert.equal(session.getContextUsage()?.percent, 4);
    assert.equal(rec.sessionRefs[0].sessionId, 'thr_1');
    assert.equal(rec.sessionRefs[0].hostMachineId, 'host-codex');

    // Inspect recorded protocol state on the mock server
    const inspectRec = makeCallbacks();
    const stateRes = await session.runTurn({
      turnId: 't2',
      prompt: 'INSPECT_STATE',
      signal: new AbortController().signal,
      callbacks: inspectRec.callbacks,
    });
    const state = JSON.parse(stateRes.finalText) as {
      initialized: boolean;
      initializeParams: {
        clientInfo: { name: string };
        capabilities: { experimentalApi: boolean };
      };
      threadStartCalls: Array<{
        approvalPolicy: string;
        sandbox: string;
        developerInstructions?: string;
      }>;
      argv: string[];
      envToken: string;
    };
    assert.equal(state.initialized, true);
    assert.equal(state.initializeParams.clientInfo.name, 'constructive');
    assert.equal(state.initializeParams.capabilities.experimentalApi, true);
    assert.equal(state.threadStartCalls[0].approvalPolicy, 'on-request');
    assert.equal(state.threadStartCalls[0].sandbox, 'workspace-write');
    assert.equal(
      state.threadStartCalls[0].developerInstructions,
      'Follow Constructive workspace rules.',
    );
    assert.ok(state.argv.some((a) => a.includes('mcp_servers.constructive.url=')));
    assert.ok(state.argv.includes('mcp_servers.constructive.tool_timeout_sec=1800'));
    assert.equal(state.envToken, 'secret');

    await session.compact?.();
    await session.dispose();
  });

  it('says when its app-server is gone', async () => {
    let pid: number | undefined;
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { OPENAI_API_KEY: 'sk-test' },
      spawnClient: (options) => {
        const rpc = CodexRpcClient.spawn(options);
        pid = rpc.pid;
        return rpc;
      },
    });
    const session = await driver.createSession({ chatId: 'chat-codex-gone', cwd: tempDir });
    assert.equal(session.isClosed?.(), false);
    process.kill(pid!);
    await until(async () => session.isClosed?.());
    await driver.dispose?.();
  });

  it('supports thread/resume and falls back to thread/start on resume error', async () => {
    const okDriver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const resumed = await okDriver.createSession({
      chatId: 'chat-res',
      cwd: tempDir,
      resumeRef: { harness: 'codex', sessionId: 'thr_existing_77' },
    });
    assert.equal(resumed.getExternalSessionRef()?.sessionId, 'thr_existing_77');
    await resumed.dispose();

    const failDriver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'resume_fail' },
    });
    const fallback = await failDriver.createSession({
      chatId: 'chat-res-fail',
      cwd: tempDir,
      resumeRef: { harness: 'codex', sessionId: 'thr_missing' },
    });
    assert.equal(fallback.getExternalSessionRef()?.sessionId, 'thr_1');
    await fallback.dispose();
  });

  it('hydrates cross-harness handoff via thread/inject_items and falls back to developerInstructions on error', async () => {
    const handoff = {
      fromHarness: 'claude' as const,
      summaryText: '<constructive_handoff from="claude">Prior work summary</constructive_handoff>',
      messages: [
        { role: 'user' as const, text: 'Build auth' },
        { role: 'assistant' as const, text: 'Auth built' },
      ],
      chars: 74,
      truncated: false,
    };

    // Happy path: thread/inject_items succeeds
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-inject-ok',
      cwd: tempDir,
      handoff,
    });
    const stateRes = await session.runTurn({
      turnId: 't1',
      prompt: 'INSPECT_STATE',
      signal: new AbortController().signal,
      callbacks: makeCallbacks().callbacks,
    });
    const state = JSON.parse(stateRes.finalText) as {
      injectItemsCalls: Array<{
        threadId: string;
        items: Array<{
          type: string;
          role: string;
          content: Array<{ type: string; text: string }>;
        }>;
      }>;
    };
    assert.equal(state.injectItemsCalls.length, 1);
    assert.deepEqual(state.injectItemsCalls[0].items, [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Build auth' }] },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Auth built' }],
      },
    ]);
    await session.dispose();

    // Fallback path: thread/inject_items rejected -> restarts thread with developerInstructions
    const fallbackDriver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'inject_fail' },
    });
    const fbSession = await fallbackDriver.createSession({
      chatId: 'chat-inject-fb',
      cwd: tempDir,
      systemPromptAppend: 'Base rules.',
      handoff,
    });
    const fbStateRes = await fbSession.runTurn({
      turnId: 't1',
      prompt: 'INSPECT_STATE',
      signal: new AbortController().signal,
      callbacks: makeCallbacks().callbacks,
    });
    const fbState = JSON.parse(fbStateRes.finalText) as {
      threadStartCalls: Array<{ developerInstructions?: string }>;
    };
    assert.equal(fbState.threadStartCalls.length, 2);
    assert.equal(
      fbState.threadStartCalls[1].developerInstructions,
      'Base rules.\n\n<constructive_handoff from="claude">Prior work summary</constructive_handoff>',
    );
    await fbSession.dispose();
  });

  it('registers inProcessTools as dynamicTools and executes item/tool/call requests', async () => {
    const receivedInputs: Record<string, unknown>[] = [];
    const deployTool: LoopbackMcpTool = {
      name: 'constructive_deploy',
      description: 'Deploy to target environment',
      inputSchema: {
        type: 'object',
        properties: { env: { type: 'string' } },
        required: ['env'],
      },
      async execute(input, ctx) {
        receivedInputs.push(input);
        ctx.reportProgress({ message: 'Uploading bundle...' });
        return {
          content: [{ type: 'text', text: `ok:${String(input.env)}` }],
        };
      },
    };

    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-dyn',
      cwd: tempDir,
      inProcessTools: [deployTool],
    });

    const rec = makeCallbacks();
    const res = await session.runTurn({
      turnId: 't-dyn',
      prompt: 'TEST_DYNAMIC_TOOL',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });

    assert.equal(res.finalText, 'Deployed: ok:staging');
    assert.deepEqual(receivedInputs, [{ env: 'staging' }]);
    assert.equal(rec.toolStarts[0].name, 'constructive_deploy');
    assert.equal(rec.toolUpdates.length, 1);
    assert.equal(rec.toolEnds[0].isError, false);

    await session.dispose();
  });

  it('skips dynamicTools when mcpEndpoint is set, passes tool_timeout_sec=1800, and preserves mcpToolCall structuredContent', async () => {
    const fallbackTool: LoopbackMcpTool = {
      name: 'get_endpoints',
      description: 'List endpoints',
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        return { content: [{ type: 'text', text: 'fallback' }] };
      },
    };

    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-mcp-dedupe',
      cwd: tempDir,
      mcpEndpoint: {
        name: 'constructive',
        url: 'http://127.0.0.1:45556/mcp/route',
        token: 'tok-dedupe',
      },
      inProcessTools: [fallbackTool],
    });

    const inspectRec = makeCallbacks();
    const stateRes = await session.runTurn({
      turnId: 't-inspect',
      prompt: 'INSPECT_STATE',
      signal: new AbortController().signal,
      callbacks: inspectRec.callbacks,
    });
    const state = JSON.parse(stateRes.finalText) as {
      threadStartCalls: Array<{ dynamicTools?: unknown }>;
      argv: string[];
    };
    assert.equal(state.threadStartCalls[0].dynamicTools, undefined);
    assert.ok(state.argv.includes('mcp_servers.constructive.tool_timeout_sec=1800'));

    const mcpRec = makeCallbacks();
    await session.runTurn({
      turnId: 't-struct',
      prompt: 'TEST_MCP_STRUCTURED',
      signal: new AbortController().signal,
      callbacks: mcpRec.callbacks,
    });
    assert.equal(mcpRec.toolEnds.length, 3);
    assert.equal(mcpRec.toolEnds[0].name, 'constructive:get_endpoints');
    assert.equal(mcpRec.toolEnds[0].isError, false);
    assert.deepEqual(mcpRec.toolEnds[0].details, {
      success: true,
      endpoints: [{ name: 'app', endpoint: 'http://127.0.0.1/graphql' }],
    });
    assert.equal(mcpRec.toolEnds[1].name, 'constructive:ping');
    assert.equal(mcpRec.toolEnds[1].isError, false);
    assert.deepEqual(mcpRec.toolEnds[1].details, {
      server: 'constructive',
      tool: 'ping',
      durationMs: 5,
      status: 'completed',
    });
    assert.equal(mcpRec.toolEnds[2].name, 'constructive:render_variants');
    assert.equal(mcpRec.toolEnds[2].isError, true);
    assert.deepEqual(mcpRec.toolEnds[2].output, {
      isError: true,
      content: [{ type: 'text', text: 'Invalid variants payload' }],
    });

    await session.dispose();
  });

  it('handles command/file/permissions approvals, requestUserInput, elicitation, guardrails, and partner auth refresh', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      evaluateGuard: (payload) => {
        const input = payload.tool_input as { command?: string };
        if (input.command?.includes('.env')) {
          return {
            decision: 'deny',
            reason: 'Reading .env is forbidden',
            violation: {
              ruleId: 'HARD-DENY-ENV',
              category: 'hard-deny',
              message: 'Blocked .env',
            },
          };
        }
        return { decision: 'allow' };
      },
      chatgptAuthTokens: async ({ previousAccountId }) => ({
        accessToken: 'jwt-refreshed-123',
        chatgptAccountId: previousAccountId ?? 'acct_new',
        chatgptPlanType: 'enterprise',
      }),
    });

    const session = await driver.createSession({
      chatId: 'chat-appr',
      cwd: tempDir,
      permissionMode: 'ask',
    });

    const seenApprovals: DriverApprovalRequest[] = [];
    const rec = makeCallbacks({
      requestApproval: async (req) => {
        seenApprovals.push(req);
        if (req.kind === 'command') return { approved: true, scope: 'session' };
        if (req.kind === 'file_change') return { approved: false, reason: 'No edits' };
        if (req.kind === 'permission') return { approved: true, scope: 'session' };
        if (req.kind === 'question') return { approved: true, answers: { framework: 'Next.js' } };
        if (req.kind === 'elicitation') {
          return { approved: true, updatedInput: { slug: 'my-app' } };
        }
        return { approved: true };
      },
    });

    const res = await session.runTurn({
      turnId: 't-appr',
      prompt: 'TEST_APPROVALS',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });

    // Guard denied `cat .env` BEFORE prompting UI, so UI saw only 5 prompts (not 6)
    assert.equal(seenApprovals.length, 5);
    assert.deepEqual(
      seenApprovals.map((a) => a.kind),
      ['command', 'file_change', 'permission', 'question', 'elicitation'],
    );

    const summary = JSON.parse(res.finalText) as Record<string, unknown>;
    assert.deepEqual(summary.cmdDecision, { decision: 'acceptForSession' });
    assert.deepEqual(summary.guardDecision, { decision: 'decline' });
    assert.deepEqual(summary.fileDecision, { decision: 'decline' });
    assert.deepEqual(summary.permDecision, {
      permissions: { network: { enabled: true } },
      scope: 'session',
    });
    assert.deepEqual(summary.inputDecision, {
      answers: { framework: { answers: ['Next.js'] } },
    });
    assert.deepEqual(summary.elicitDecision, {
      action: 'accept',
      content: { slug: 'my-app' },
      _meta: null,
    });
    assert.deepEqual(summary.authRefresh, {
      accessToken: 'jwt-refreshed-123',
      chatgptAccountId: 'acct_old',
      chatgptPlanType: 'enterprise',
    });

    await session.dispose();

    // Verify guardrails are ALSO enforced in `full` mode (approvalPolicy: 'never', sandbox: 'danger-full-access')
    const fullSession = await driver.createSession({
      chatId: 'chat-full-guard',
      cwd: tempDir,
      permissionMode: 'full',
    });
    const fullRes = await fullSession.runTurn({
      turnId: 't-full-guard',
      prompt: 'TEST_FULL_MODE_GUARD',
      signal: new AbortController().signal,
      callbacks: makeCallbacks().callbacks,
    });
    assert.equal(fullRes.stopReason, 'error');
    assert.equal(fullRes.errorMessage, 'Reading .env is forbidden');
    await fullSession.dispose();
  });

  it('auto-grants item/permissions/requestApproval in full mode while enforcing guardrails and keeping requestUserInput interactive', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      evaluateGuard: (payload) => {
        const input = payload.tool_input as { file_path?: string; path?: string };
        const p = input.file_path ?? input.path ?? '';
        if (p.endsWith('.env')) {
          return {
            decision: 'deny',
            reason: 'Access to .env is forbidden',
            violation: {
              ruleId: 'HARD-DENY-ENV',
              category: 'hard-deny',
              message: 'Blocked .env',
              path: p,
            },
          };
        }
        return { decision: 'allow' };
      },
    });

    const session = await driver.createSession({
      chatId: 'chat-full-perm',
      cwd: tempDir,
      permissionMode: 'ask',
    });

    // Switch live mid-session into `full` mode.
    await session.setPermissionMode?.('full');

    const seenApprovals: DriverApprovalRequest[] = [];
    const rec = makeCallbacks({
      requestApproval: async (req) => {
        seenApprovals.push(req);
        if (req.kind === 'question') {
          return { approved: true, answers: { target: 'Staging' } };
        }
        return { approved: false, reason: 'Should not prompt in full mode' };
      },
    });

    const res = await session.runTurn({
      turnId: 't-full-perm',
      prompt: 'TEST_FULL_PERMISSIONS_APPROVAL',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });

    // Routine permission auto-granted; forbidden `.env` permission denied by guard; only user question prompted.
    assert.deepEqual(
      seenApprovals.map((a) => a.kind),
      ['question'],
    );
    const summary = JSON.parse(res.finalText) as Record<string, unknown>;
    assert.deepEqual(summary.netPerm, {
      permissions: { network: { enabled: true } },
      scope: 'turn',
    });
    assert.deepEqual(summary.envPerm, {
      permissions: {},
      scope: 'turn',
    });
    assert.deepEqual(summary.inputDecision, {
      answers: { target: { answers: ['Staging'] } },
    });

    // Downgrade back to `ask` -> permission approval prompts again.
    await session.setPermissionMode?.('ask');
    seenApprovals.length = 0;
    const askRes = await session.runTurn({
      turnId: 't-ask-perm',
      prompt: 'TEST_FULL_PERMISSIONS_APPROVAL',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });
    assert.deepEqual(
      seenApprovals.map((a) => a.kind),
      ['permission', 'question'],
    );
    const askSummary = JSON.parse(askRes.finalText) as Record<string, unknown>;
    assert.deepEqual(askSummary.netPerm, {
      permissions: {},
      scope: 'turn',
    });

    await session.dispose();
  });

  it('auto-approves remaining approvals after mid-turn switch to full mode without leaking prompts', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-mid-turn-yolo',
      cwd: tempDir,
      permissionMode: 'ask',
    });

    const seen: string[] = [];
    const rec = makeCallbacks({
      requestApproval: async (req) => {
        seen.push(req.toolName);
        // Flip into `full` mode mid-turn while this turn is still active in `on-request` policy.
        await session.setPermissionMode?.('full');
        return { approved: true, scope: 'once' };
      },
    });

    const res = await session.runTurn({
      turnId: 't-mid-yolo',
      prompt: 'TEST_MID_TURN_YOLO_SWITCH',
      signal: new AbortController().signal,
      callbacks: rec.callbacks,
    });

    // Only the initial command before switching prompted; all subsequent approvals auto-resolved.
    assert.deepEqual(seen, ['commandExecution']);
    const summary = JSON.parse(res.finalText) as Record<string, unknown>;
    assert.deepEqual(summary.firstCmd, { decision: 'accept' });
    assert.deepEqual(summary.secondCmd, { decision: 'accept' });
    assert.deepEqual(summary.fileAppr, { decision: 'accept' });
    assert.deepEqual(summary.permAppr, {
      permissions: { network: { enabled: true } },
      scope: 'turn',
    });

    await session.dispose();
  });

  it('supports mid-turn turn/steer and AbortSignal turn/interrupt', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-steer',
      cwd: tempDir,
    });

    // Idle steer returns false
    assert.equal(await session.steer('idle'), false);

    // 1. Mid-turn steer
    const steerRec = makeCallbacks();
    const steerTurn = session.runTurn({
      turnId: 't-steer',
      prompt: 'WAIT_FOR_STEER_OR_ABORT',
      signal: new AbortController().signal,
      callbacks: steerRec.callbacks,
    });
    await new Promise((r) => setTimeout(r, 40));
    const steered = await session.steer('Switch to minimal diff');
    assert.equal(steered, true);
    const steerRes = await steerTurn;
    assert.equal(steerRes.stopReason, 'stop');
    assert.equal(steerRes.finalText, 'Steered: Switch to minimal diff');

    // 2. AbortSignal -> turn/interrupt
    const abortCtrl = new AbortController();
    const abortTurn = session.runTurn({
      turnId: 't-abort',
      prompt: 'WAIT_FOR_STEER_OR_ABORT',
      signal: abortCtrl.signal,
      callbacks: makeCallbacks().callbacks,
    });
    await new Promise((r) => setTimeout(r, 40));
    abortCtrl.abort();
    const abortRes = await abortTurn;
    assert.equal(abortRes.stopReason, 'aborted');

    await session.dispose();
  });

  it('mapCodexModelList orders defaults first, deduplicates, filters hidden, and extracts metadata', () => {
    const records: CodexModelRecord[] = [
      {
        id: 'gpt-5.6-luna',
        displayName: 'GPT-5.6-Luna',
        hidden: false,
        contextWindow: 272_000,
        inputModalities: ['text', 'image'],
        isDefault: false,
      },
      {
        id: 'secret-hidden',
        displayName: 'Hidden',
        hidden: true,
      },
      {
        model: 'gpt-6-luna',
        displayName: 'GPT-6-Luna',
        hidden: false,
        isDefault: true,
      },
      {
        id: 'gpt-5.6-luna',
        displayName: 'Duplicate Should Be Ignored',
      },
      {
        id: 'text-only-codex',
        inputModalities: ['text'],
      },
    ];

    const mapped = mapCodexModelList(records);
    assert.deepEqual(
      mapped.map((m) => ({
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
          id: 'gpt-6-luna',
          name: 'GPT-6-Luna',
          provider: 'harness:codex',
          harness: 'codex',
          harnessName: 'Codex',
          supportsImages: true,
          contextWindow: 400_000,
        },
        {
          id: 'gpt-5.6-luna',
          name: 'GPT-5.6-Luna',
          provider: 'harness:codex',
          harness: 'codex',
          harnessName: 'Codex',
          supportsImages: true,
          contextWindow: 272_000,
        },
        {
          id: 'text-only-codex',
          name: 'text-only-codex',
          provider: 'harness:codex',
          harness: 'codex',
          harnessName: 'Codex',
          supportsImages: false,
          contextWindow: 400_000,
        },
      ],
    );
  });

  it('probeCodexCliModels paginates model/list, guards cursor loops, and handles errors/timeouts cleanly', async () => {
    const paginated = await probeCodexCliModels({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'paginated_models' },
    });
    assert.ok(paginated);
    assert.deepEqual(
      paginated.map((m) => m.id),
      ['gpt-6-luna', 'gpt-5.6-luna', 'codex-text-only'],
    );
    assert.equal(paginated[0].name, 'GPT-6-Luna');
    assert.equal(paginated[1].contextWindow, 272_000);
    assert.equal(paginated[2].supportsImages, false);

    // Repeating cursor must not loop forever.
    const looped = await probeCodexCliModels({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'looping_cursor' },
    });
    assert.ok(looped);
    assert.deepEqual(
      looped.map((m) => m.id),
      ['gpt-6-luna'],
    );

    // Server RPC error returns undefined cleanly.
    const errored = await probeCodexCliModels({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'error_models' },
    });
    assert.equal(errored, undefined);

    // Missing binary (ENOENT) returns undefined cleanly without throwing or leaking timers.
    const missing = await probeCodexCliModels({
      binaryPath: join(tempDir, 'definitely-missing-codex'),
      timeoutMs: 500,
    });
    assert.equal(missing, undefined);

    // Hung server times out within bounded duration and tears down subprocess.
    const t0 = Date.now();
    const timedOut = await probeCodexCliModels({
      binaryPath: process.execPath,
      args: [mockServerPath],
      env: { MOCK_SCENARIO: 'hang_models' },
      timeoutMs: 150,
      killGraceMs: 100,
    });
    const elapsed = Date.now() - t0;
    assert.equal(timedOut, undefined);
    assert.ok(elapsed < 2_000, `expected bounded timeout cleanup, got ${elapsed}ms`);
  });

  it('probe() caches live models, bypasses cache on { force: true }, syncs createSession discovery, and falls back on error', async () => {
    let probeCalls = 0;
    let nextResult: 'v1' | 'v2' | 'throw' = 'v1';

    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeBinaryVersion: async () => '0.179.0',
      env: { OPENAI_API_KEY: 'sk-test', MOCK_SCENARIO: 'paginated_models' },
      probeModels: async () => {
        probeCalls += 1;
        if (nextResult === 'throw') {
          throw new Error('probe failed');
        }
        if (nextResult === 'v1') {
          return [
            {
              provider: 'harness:codex',
              id: 'gpt-6-luna',
              name: 'GPT-6-Luna',
              harness: 'codex',
              harnessName: 'Codex',
              supportsImages: true,
              contextWindow: 400_000,
            },
          ];
        }
        return [
          {
            provider: 'harness:codex',
            id: 'gpt-next',
            name: 'GPT-Next',
            harness: 'codex',
            harnessName: 'Codex',
            supportsImages: true,
            contextWindow: 400_000,
          },
        ];
      },
    });

    // 1. First probe populates cache.
    const s1 = await driver.probe();
    assert.equal(s1.authState, 'ready');
    assert.equal(probeCalls, 1);
    assert.deepEqual(
      s1.models.map((m) => m.id),
      ['gpt-6-luna'],
    );

    // 2. Second non-forced probe hits cache without re-probing.
    nextResult = 'v2';
    const s2 = await driver.probe();
    assert.equal(probeCalls, 1);
    assert.deepEqual(
      s2.models.map((m) => m.id),
      ['gpt-6-luna'],
    );

    // 3. Forced probe bypasses cache and discovers fresh models.
    const s3 = await driver.probe({ force: true });
    assert.equal(probeCalls, 2);
    assert.deepEqual(
      s3.models.map((m) => m.id),
      ['gpt-next'],
    );

    // 4. Forced probe failure retains previously cached models and never throws.
    nextResult = 'throw';
    const s4 = await driver.probe({ force: true });
    assert.equal(probeCalls, 3);
    assert.equal(s4.authState, 'ready');
    assert.deepEqual(
      s4.models.map((m) => m.id),
      ['gpt-next'],
    );

    // 5. createSession paginated model/list updates the same cache key read by probe().
    const session = await driver.createSession({
      chatId: 'chat-cache-sync',
      cwd: tempDir,
    });
    // Wait briefly for fire-and-forget paginated model/list to settle.
    for (let i = 0; i < 20; i++) {
      const current = await driver.listModels();
      if (current.some((m) => m.id === 'codex-text-only')) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const afterSession = await driver.probe();
    assert.equal(probeCalls, 3, 'non-forced probe should use session-updated cache entry');
    assert.deepEqual(
      afterSession.models.map((m) => m.id),
      ['gpt-6-luna', 'gpt-5.6-luna', 'codex-text-only'],
    );
    await session.dispose();

    // 6. Fallback to DEFAULT_CODEX_MODELS when initial out-of-band probe fails.
    const failingDriver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
      probeBinaryVersion: async () => '0.179.0',
      env: { OPENAI_API_KEY: 'sk-test', MOCK_SCENARIO: 'error_models' },
    });
    const fallbackStatus = await failingDriver.probe();
    assert.equal(fallbackStatus.authState, 'ready');
    assert.ok(fallbackStatus.models.length >= 3);
    assert.equal(fallbackStatus.models[0].provider, 'harness:codex');

    // 7. Injected spawnClient without probeModels skips spawning CLI during probe().
    let spawnClientCalls = 0;
    const hermeticDriver = createCodexDriver({
      binaryPath: process.execPath,
      probeBinaryVersion: async () => '0.179.0',
      env: { OPENAI_API_KEY: 'sk-test' },
      spawnClient: (opts) => {
        spawnClientCalls += 1;
        return CodexRpcClient.spawn(opts);
      },
    });
    const hermeticStatus = await hermeticDriver.probe();
    assert.equal(hermeticStatus.authState, 'ready');
    assert.equal(spawnClientCalls, 0);
    assert.ok(hermeticStatus.models.length >= 3);

    // 8. Switching auth contexts + forced probe failure restores that auth context's cached models.
    const mutableEnv: Record<string, string | undefined> = { OPENAI_API_KEY: 'sk-a' };
    let failNext = false;
    const authSwitchDriver = createCodexDriver({
      binaryPath: process.execPath,
      probeBinaryVersion: async () => '0.179.0',
      env: mutableEnv,
      probeModels: async ({ authSummary }) => {
        if (failNext) throw new Error('temporary outage');
        return [
          {
            provider: 'harness:codex',
            id: authSummary === 'OpenAI API key' ? 'gpt-6-key-a' : 'gpt-6-token-b',
            name: authSummary ?? 'model',
            harness: 'codex',
            harnessName: 'Codex',
            supportsImages: true,
            contextWindow: 400_000,
          },
        ];
      },
    });
    const resA = await authSwitchDriver.probe();
    assert.deepEqual(
      resA.models.map((m) => m.id),
      ['gpt-6-key-a'],
    );
    delete mutableEnv.OPENAI_API_KEY;
    mutableEnv.CODEX_ACCESS_TOKEN = 'ent-tok-b';
    const resB = await authSwitchDriver.probe();
    assert.deepEqual(
      resB.models.map((m) => m.id),
      ['gpt-6-token-b'],
    );
    delete mutableEnv.CODEX_ACCESS_TOKEN;
    mutableEnv.OPENAI_API_KEY = 'sk-a';
    failNext = true;
    const resAFailedForce = await authSwitchDriver.probe({ force: true });
    assert.deepEqual(
      resAFailedForce.models.map((m) => m.id),
      ['gpt-6-key-a'],
    );
  });

  it('maps ask mode to untrusted approvalPolicy and separates consecutive agentMessage items cleanly', async () => {
    const driver = createCodexDriver({
      binaryPath: process.execPath,
      args: [mockServerPath],
    });
    const session = await driver.createSession({
      chatId: 'chat-ask-and-sep',
      cwd: tempDir,
      permissionMode: 'ask',
    });

    const stateRes = await session.runTurn({
      turnId: 't-inspect',
      prompt: 'INSPECT_STATE',
      signal: new AbortController().signal,
      callbacks: makeCallbacks().callbacks,
    });
    const state = JSON.parse(stateRes.finalText) as {
      threadStartCalls: Array<{ approvalPolicy: string; sandbox: string }>;
    };
    assert.equal(state.threadStartCalls[0].approvalPolicy, 'untrusted');
    assert.equal(state.threadStartCalls[0].sandbox, 'workspace-write');

    const multiRec = makeCallbacks();
    const multiRes = await session.runTurn({
      turnId: 't-multi',
      prompt: 'TEST_MULTI_AGENT_MESSAGES',
      signal: new AbortController().signal,
      callbacks: multiRec.callbacks,
    });
    assert.equal(multiRes.finalText, 'Checking workspace.\n\nDone!');
    assert.equal(multiRec.textDeltas.join(''), 'Checking workspace.\n\nDone!');

    await session.dispose();
  });
});
