import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type CodexDriverConfig,
  type CodexModelRecord,
  createCodexDriver,
  mapCodexModelList,
  probeCodexCliModels,
} from '../src/drivers/drivers/codex-driver.js';
import { CodexRpcClient, CodexRpcError, type CodexRpcSpawnOptions } from '../src/drivers/drivers/codex-rpc.js';
import type {
  AgentDriverSession,
  DriverApprovalRequest,
  DriverSessionOptions,
  LoopbackMcpTool,
} from '../src/drivers/types.js';
import {
  createInProcessRpcChild,
  denyGuard,
  makeTestHandoff,
  makeTestModel,
  modelIds,
  runRecordedTurn,
  sleep,
  withDriverSession,
} from './_driver-test-helpers.js';

// Real OS subprocess script for OS-level CodexRpcClient & timeout tests.
const OS_CODEX_PROBE_SCRIPT = String.raw`
import readline from 'node:readline';
const scenario = process.env.MOCK_SCENARIO || 'basic';
if (process.env.STDERR_BYTES) process.stderr.write('E'.repeat(Number(process.env.STDERR_BYTES) - 9) + 'TAIL_END\n');
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') process.stdout.write(JSON.stringify({ id: msg.id, result: { userAgent: 'codex-mock/0.177.3' } }) + '\n');
  else if (msg.method === 'model/list' && scenario !== 'hang_models') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { data: [{ id: 'gpt-5.4', model: 'gpt-5.4', displayName: 'GPT-5.4', hidden: false, inputModalities: ['text', 'image'] }], nextCursor: null } }) + '\n');
  else if (msg.method === 'thread/resume') process.stdout.write(JSON.stringify({ id: msg.id, error: { code: -32600, message: 'Thread not found on disk' } }) + '\n');
});
`;

type MockCodexScenario =
  | 'full_flow'
  | 'resume_fail'
  | 'inject_fail'
  | 'paginated_models'
  | 'looping_cursor'
  | 'error_models'
  | 'hang_models';

const codexModel = (id: string, displayName?: string, extra: Record<string, unknown> = {}) => ({
  id,
  model: id,
  ...(displayName ? { displayName } : {}),
  hidden: false,
  ...extra,
});

function createMockCodexSpawner(
  scenario: MockCodexScenario = 'full_flow',
  beforeTurnStartReply?: (prompt: string) => void,
): NonNullable<CodexDriverConfig['spawnClient']> {
  return (spawnOpts: CodexRpcSpawnOptions) => {
    const state = {
      argv: [...spawnOpts.args],
      envToken: spawnOpts.env?.CONSTRUCTIVE_MCP_TOKEN ?? null,
      initialized: false,
      initializeParams: null as unknown,
      threadStartCalls: [] as unknown[],
      threadResumeCalls: [] as unknown[],
      injectItemsCalls: [] as unknown[],
      steerCalls: [] as unknown[],
      interruptCalls: [] as unknown[],
      compactCalls: [] as unknown[],
      serverReplies: {} as Record<string, unknown>,
      threadSeq: 0,
      turnSeq: 0,
    };

    const child = createInProcessRpcChild(
      async (msg, ctx) => {
        const { id, method, params = {} } = msg;
        if (method === 'initialized') return void (state.initialized = true);
        if (id === undefined) return;

        if (method === 'initialize') {
          state.initializeParams = params;
          return ctx.sendResult(id, {
            userAgent: 'codex-mock/0.177.3',
            codexHome: '/tmp/.codex',
            platformFamily: 'unix',
            platformOs: 'macos',
          });
        }
        if (method === 'model/list') {
          if (scenario === 'hang_models') return;
          if (scenario === 'error_models')
            return ctx.sendError(id, -32601, 'model/list unavailable');
          if (scenario === 'looping_cursor') {
            return ctx.sendResult(id, {
              data: [
                codexModel('gpt-6-luna', 'GPT-6-Luna', {
                  isDefault: true,
                  inputModalities: ['text', 'image'],
                }),
              ],
              nextCursor: 'stuck-cursor',
            });
          }
          if (scenario === 'paginated_models') {
            return ctx.sendResult(
              id,
              !params.cursor
                ? {
                  data: [
                    codexModel('gpt-5.6-luna', 'GPT-5.6-Luna', {
                      isDefault: false,
                      contextWindow: 272_000,
                      inputModalities: ['text', 'image'],
                    }),
                    codexModel('internal-hidden', 'Hidden Model', { hidden: true }),
                  ],
                  nextCursor: 'page-2',
                }
                : {
                  data: [
                    codexModel('gpt-5.6-luna', 'GPT-5.6-Luna Duplicate'),
                    codexModel('gpt-6-luna', 'GPT-6-Luna', {
                      isDefault: true,
                      inputModalities: ['text', 'image'],
                    }),
                    codexModel('codex-text-only', undefined, { inputModalities: ['text'] }),
                  ],
                  nextCursor: null,
                },
            );
          }
          // Headered response verifies both headered & headerless inbound frames work.
          return ctx.send({
            jsonrpc: '2.0',
            id,
            result: {
              data: [codexModel('gpt-5.4', 'GPT-5.4', { inputModalities: ['text', 'image'] })],
              nextCursor: null,
            },
          });
        }
        if (method === 'thread/start') {
          state.threadStartCalls.push(params);
          return ctx.sendResult(id, { thread: { id: `thr_${++state.threadSeq}` } });
        }
        if (method === 'thread/resume') {
          state.threadResumeCalls.push(params);
          return scenario === 'resume_fail'
            ? ctx.sendError(id, -32600, 'Thread not found on disk')
            : ctx.sendResult(id, { thread: { id: params.threadId } });
        }
        if (method === 'thread/inject_items') {
          state.injectItemsCalls.push(params);
          return scenario === 'inject_fail'
            ? ctx.sendError(id, -32601, 'thread/inject_items unsupported')
            : ctx.sendResult(id, {});
        }
        if (method === 'thread/compact/start') {
          state.compactCalls.push(params);
          return ctx.sendResult(id, {});
        }
        if (method === 'turn/steer') {
          state.steerCalls.push(params);
          ctx.sendResult(id, { turnId: params.expectedTurnId });
          const text = String(
            (Array.isArray(params.input) ? (params.input[0] as { text?: string })?.text : '') ?? '',
          );
          ctx.notify('item/agentMessage/delta', {
            threadId: params.threadId,
            turnId: params.expectedTurnId,
            itemId: 'am_steer',
            delta: `Steered: ${text}`,
          });
          return ctx.notify('turn/completed', {
            threadId: params.threadId,
            turn: { id: params.expectedTurnId, status: 'completed', error: null },
          });
        }
        if (method === 'turn/interrupt') {
          state.interruptCalls.push(params);
          ctx.sendResult(id, {});
          return ctx.notify('turn/completed', {
            threadId: params.threadId,
            turn: { id: params.turnId, status: 'interrupted', error: null },
          });
        }
        if (method !== 'turn/start') return;

        const turnId = `turn_${++state.turnSeq}`;
        const threadId = String(params.threadId);
        const promptText = String(
          (Array.isArray(params.input) ? (params.input[0] as { text?: string })?.text : '') ?? '',
        );
        beforeTurnStartReply?.(promptText);
        ctx.sendResult(id, { turn: { id: turnId } });
        ctx.notify('turn/started', { threadId, turn: { id: turnId } });

        const emit = (evMethod: string, extra: Record<string, unknown>) =>
          ctx.notify(evMethod, { threadId, turnId, ...extra });
        const ask = <T = unknown>(reqMethod: string, extra: Record<string, unknown>) =>
          ctx.requestClient<T>(reqMethod, { threadId, turnId, ...extra });
        const askCmd = (itemId: string, command: string, extra: Record<string, unknown> = {}) =>
          ask('item/commandExecution/requestApproval', { itemId, command, cwd: '/repo', ...extra });
        const askPerm = (
          itemId: string,
          reason: string,
          permissions: Record<string, unknown>,
          cwd?: string,
        ) =>
          ask('item/permissions/requestApproval', {
            itemId,
            reason,
            permissions,
            ...(cwd ? { cwd } : {}),
          });
        const askUserQ = (
          itemId: string,
          qId: string,
          header: string,
          question: string,
          options: Array<{ label: string; description?: string }>,
        ) =>
          ask('item/tool/requestUserInput', {
            itemId,
            questions: [{ id: qId, header, question, isOther: true, options }],
          });
        const complete = (itemId?: string, text?: string) => {
          if (itemId && text !== undefined)
            emit('item/agentMessage/delta', { itemId, delta: text });
          ctx.notify('turn/completed', {
            threadId,
            turn: { id: turnId, status: 'completed', error: null },
          });
        };
        const emitMcp = (itemId: string, tool: string, result: unknown, durationMs: number) => {
          const base = {
            type: 'mcpToolCall',
            id: itemId,
            server: 'constructive',
            tool,
            arguments: {},
          };
          emit('item/started', { item: { ...base, status: 'inProgress' } });
          emit('item/completed', {
            item: { ...base, status: 'completed', result, error: null, durationMs },
          });
        };

        if (promptText === 'INSPECT_STATE') return complete('am_state', JSON.stringify(state));
        if (promptText === 'TEST_MULTI_AGENT_MESSAGES') {
          for (const [itemId, text] of [
            ['am_1', 'Checking workspace.'],
            ['am_2', 'Done!'],
          ]) {
            emit('item/started', { item: { type: 'agentMessage', id: itemId } });
            emit('item/agentMessage/delta', { itemId, delta: text });
            emit('item/completed', { item: { type: 'agentMessage', id: itemId, text } });
          }
          return complete();
        }
        if (promptText === 'WAIT_FOR_STEER_OR_ABORT') {
          return emit('item/reasoning/summaryTextDelta', { itemId: 'r_wait', delta: 'Working...' });
        }
        if (promptText === 'TEST_DYNAMIC_TOOL') {
          const base = {
            type: 'dynamicToolCall',
            id: 'dyn_1',
            tool: 'constructive_deploy',
            arguments: { env: 'staging' },
          };
          emit('item/started', { item: base });
          const dynRes = await ask<{ success: boolean; contentItems: Array<{ text?: string }> }>(
            'item/tool/call',
            {
              callId: 'dyn_1',
              namespace: null,
              tool: 'constructive_deploy',
              arguments: { env: 'staging' },
            },
          );
          state.serverReplies.dynamicTool = dynRes;
          emit('item/completed', {
            item: {
              ...base,
              status: dynRes.success ? 'completed' : 'failed',
              contentItems: dynRes.contentItems,
              success: dynRes.success,
              durationMs: 12,
            },
          });
          return complete('am_dyn', `Deployed: ${dynRes.contentItems?.[0]?.text ?? ''}`);
        }
        if (promptText === 'TEST_APPROVALS') {
          const cmdDecision = await askCmd('cmd_1', 'pnpm test', { kind: 'command' });
          const guardDecision = await askCmd('cmd_env', 'cat .env', { kind: 'command' });
          emit('item/started', {
            item: {
              type: 'fileChange',
              id: 'fc_1',
              changes: [{ path: 'src/app.ts', kind: 'update', diff: '@@ -1 +1 @@\n-old\n+new' }],
              status: 'inProgress',
            },
          });
          const fileDecision = await ask('item/fileChange/requestApproval', {
            itemId: 'fc_1',
            reason: 'Edit src/app.ts',
          });
          const permDecision = await askPerm(
            'perm_1',
            'Allow network access',
            { network: { enabled: true } },
            '/repo',
          );
          const inputDecision = await askUserQ(
            'q_1',
            'framework',
            'Framework',
            'Pick a framework',
            [
              { label: 'Next.js', description: 'React SSR' },
              { label: 'Vite', description: 'SPA' },
            ],
          );
          const elicitDecision = await ask('mcpServer/elicitation/request', {
            serverName: 'billing',
            mode: 'form',
            message: 'Confirm workspace slug',
            requestedSchema: { type: 'object', properties: { slug: { type: 'string' } } },
          });
          const authRefresh = await ctx.requestClient('account/chatgptAuthTokens/refresh', {
            reason: 'unauthorized',
            previousAccountId: 'acct_old',
          });
          return complete(
            'am_appr',
            JSON.stringify({
              cmdDecision,
              guardDecision,
              fileDecision,
              permDecision,
              inputDecision,
              elicitDecision,
              authRefresh,
            }),
          );
        }
        if (promptText === 'TEST_MID_TURN_YOLO_SWITCH') {
          const firstCmd = await askCmd('cmd_mid_1', 'echo first', { approvalId: 'appr_mid_1' });
          const secondCmd = await askCmd('cmd_mid_2', 'echo second', { approvalId: 'appr_mid_2' });
          const fileAppr = await ask('item/fileChange/requestApproval', {
            itemId: 'fc_mid_1',
            reason: 'Edit mid-turn',
            changes: [{ path: '/repo/a.ts', diff: '+1' }],
          });
          const permAppr = await askPerm('perm_mid_1', 'Allow network', {
            network: { enabled: true },
          });
          return complete('am_mid', JSON.stringify({ firstCmd, secondCmd, fileAppr, permAppr }));
        }
        if (promptText === 'TEST_FULL_PERMISSIONS_APPROVAL') {
          const netPerm = await askPerm(
            'perm_net',
            'Allow network access',
            { network: { enabled: true } },
            '/repo',
          );
          const envPerm = await askPerm(
            'perm_env',
            'Read .env file',
            { fileSystem: { read: ['/repo/.env'] } },
            '/repo',
          );
          const inputDecision = await askUserQ('q_full', 'target', 'Target', 'Choose target', [
            { label: 'Staging' },
            { label: 'Prod' },
          ]);
          return complete('am_full_perm', JSON.stringify({ netPerm, envPerm, inputDecision }));
        }
        if (promptText === 'TEST_FULL_MODE_GUARD') {
          return emit('item/started', {
            item: {
              type: 'commandExecution',
              id: 'cmd_bad',
              command: 'cat .env',
              cwd: '/repo',
              status: 'inProgress',
            },
          });
        }
        if (promptText === 'TEST_MCP_STRUCTURED') {
          emitMcp(
            'mcp_struct_1',
            'get_endpoints',
            {
              content: [{ type: 'text', text: 'NAME ENDPOINT' }],
              structuredContent: {
                success: true,
                endpoints: [{ name: 'app', endpoint: 'http://127.0.0.1/graphql' }],
              },
            },
            12,
          );
          emitMcp('mcp_plain_1', 'ping', { content: [{ type: 'text', text: 'pong' }] }, 5);
          emitMcp(
            'mcp_err_1',
            'render_variants',
            { isError: true, content: [{ type: 'text', text: 'Invalid variants payload' }] },
            7,
          );
          return complete();
        }

        // Default rich streaming flow
        emit('item/reasoning/summaryTextDelta', {
          itemId: 'r_1',
          delta: 'Planning ',
          summaryIndex: 0,
        });
        emit('item/reasoning/textDelta', { itemId: 'r_1', delta: 'changes.', contentIndex: 0 });
        const cmd = { type: 'commandExecution', id: 'cmd_run', command: 'echo hi', cwd: '/repo' };
        emit('item/started', { item: { ...cmd, status: 'inProgress' } });
        emit('item/commandExecution/outputDelta', { itemId: 'cmd_run', delta: 'hi\n' });
        emit('item/completed', {
          item: {
            ...cmd,
            status: 'completed',
            aggregatedOutput: 'hi\n',
            exitCode: 0,
            durationMs: 4,
          },
        });
        emitMcp('mcp_1', 'db_status', { ok: true }, 3);
        const collab = {
          type: 'collabAgentToolCall',
          id: 'col_1',
          tool: 'spawnAgent',
          senderThreadId: threadId,
          receiverThreadIds: ['thr_sub'],
        };
        emit('item/started', {
          item: { ...collab, status: 'inProgress', prompt: 'audit', model: 'gpt-5.4' },
        });
        emit('item/completed', {
          item: {
            ...collab,
            status: 'completed',
            agentsStates: { thr_sub: { status: 'completed' } },
          },
        });
        emit('turn/diff/updated', { diff: '--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-1\n+2' });
        emit('thread/tokenUsage/updated', {
          tokenUsage: {
            total: {
              totalTokens: 8000,
              inputTokens: 6000,
              cachedInputTokens: 1000,
              cacheWriteInputTokens: 0,
              outputTokens: 1500,
              reasoningOutputTokens: 500,
            },
            last: {
              totalTokens: 2000,
              inputTokens: 1200,
              cachedInputTokens: 300,
              cacheWriteInputTokens: 0,
              outputTokens: 600,
              reasoningOutputTokens: 200,
            },
            modelContextWindow: 200_000,
          },
        });
        emit('item/agentMessage/delta', { itemId: 'am_1', delta: 'All ' });
        complete('am_1', 'done!');
      },
      { headered: false, startServerReqId: 5000 },
    );

    return new CodexRpcClient(child, {
      defaultTimeoutMs: spawnOpts.defaultTimeoutMs,
      killGraceMs: spawnOpts.killGraceMs,
      stderrLimit: spawnOpts.stderrLimit,
      onStderr: spawnOpts.onStderr,
      onProtocolError: spawnOpts.onProtocolError,
    });
  };
}

let tempDir = '';
let osProbeScriptPath = '';

const makeCodexDriver = (
  scenario: MockCodexScenario = 'full_flow',
  overrides: Partial<CodexDriverConfig> = {},
) =>
  createCodexDriver({
    binaryPath: process.execPath,
    spawnClient: createMockCodexSpawner(scenario),
    ...overrides,
  });

const withCodexSession = <T>(
  scenario: MockCodexScenario,
  sessionOpts: Partial<DriverSessionOptions>,
  fn: Parameters<typeof withDriverSession<T>>[2],
  driverOverrides?: Partial<CodexDriverConfig>,
) =>
    withDriverSession(
      makeCodexDriver(scenario, driverOverrides),
      { chatId: 'chat-codex', cwd: tempDir, ...sessionOpts },
      fn,
    );

const inspectCodexState = async <T = Record<string, unknown>>(session: AgentDriverSession) =>
  JSON.parse((await runRecordedTurn(session, 'INSPECT_STATE')).result.finalText) as T;

beforeAll(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'codex-driver-test-'));
  osProbeScriptPath = join(tempDir, 'os-codex-probe.mjs');
  await writeFile(osProbeScriptPath, OS_CODEX_PROBE_SCRIPT, 'utf8');
});

afterAll(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

describe('CodexRpcClient (real subprocess OS-level invariants)', () => {
  it('handles headerless & headered JSON-RPC responses, errors, stderr ring, and clean close', async () => {
    const rpc = CodexRpcClient.spawn({
      command: process.execPath,
      args: [osProbeScriptPath],
      env: { ...process.env, STDERR_BYTES: String(12 * 1024) },
      stderrLimit: 8 * 1024,
    });
    const initRes = await rpc.request<{ userAgent: string }>('initialize', {
      clientInfo: { name: 'constructive', title: 'Constructive', version: '0.1.0' },
      capabilities: { experimentalApi: true, optOutNotificationMethods: [] },
    });
    assert.equal(initRes.userAgent, 'codex-mock/0.177.3');
    rpc.notify('initialized');

    await sleep(30);
    assert.ok(Buffer.byteLength(rpc.getStderrTail(), 'utf8') <= 8 * 1024);
    assert.ok(rpc.getStderrTail().endsWith('TAIL_END\n'));

    assert.equal(
      (await rpc.request<{ data: Array<{ id: string }> }>('model/list', {})).data[0].id,
      'gpt-5.4',
    );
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
    const driver = makeCodexDriver('full_flow', {
      probeBinaryVersion: async () => '0.177.3',
      env: { OPENAI_API_KEY: 'sk-test' },
    });
    assert.equal(driver.id, 'codex');
    assert.equal(driver.name, 'Codex');

    const status = await driver.probe();
    assert.deepEqual(
      [status.installed, status.version, status.authState],
      [true, '0.177.3', 'ready'],
    );
    assert.ok(status.complianceNote?.includes('Sign in with ChatGPT'));

    await withDriverSession(
      driver,
      {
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
      },
      async (session) => {
        const { result: res, rec } = await runRecordedTurn(session, 'Run echo', { turnId: 't1' });
        assert.deepEqual(
          [res.stopReason, res.finalText, res.finalThinking],
          ['stop', 'All done!', 'Planning changes.'],
        );
        assert.deepEqual(rec.textDeltas, ['All ', 'done!']);
        assert.deepEqual(rec.thinkingDeltas, ['Planning ', 'changes.']);
        assert.deepEqual(
          rec.toolStarts.map((t) => t.name),
          ['commandExecution', 'constructive:db_status', 'collab:spawnAgent'],
        );
        assert.deepEqual(
          [
            rec.toolUpdates.length,
            rec.toolUpdates[0].partialResult,
            rec.toolEnds.length,
            rec.diffs.length,
            rec.diffs[0].unifiedDiff.includes('+2'),
          ],
          [1, 'hi\n', 3, 1, true],
        );
        assert.deepEqual(
          [
            rec.usages[0].inputTokens,
            rec.usages[0].thinkingTokens,
            rec.contextUsages[0].tokens,
            rec.contextUsages[0].contextWindow,
            session.getContextUsage()?.percent,
            rec.sessionRefs[0].sessionId,
            rec.sessionRefs[0].hostMachineId,
          ],
          [1200, 200, 8000, 200_000, 4, 'thr_1', 'host-codex'],
        );

        const state = await inspectCodexState<{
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
        }>(session);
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
      },
    );
  });

  it('supports thread/resume and falls back to thread/start on resume error', async () => {
    await withCodexSession(
      'full_flow',
      { chatId: 'chat-res', resumeRef: { harness: 'codex', sessionId: 'thr_existing_77' } },
      async (s) => {
        assert.equal(s.getExternalSessionRef()?.sessionId, 'thr_existing_77');
      },
    );
    await withCodexSession(
      'resume_fail',
      { chatId: 'chat-res-fail', resumeRef: { harness: 'codex', sessionId: 'thr_missing' } },
      async (s) => {
        assert.equal(s.getExternalSessionRef()?.sessionId, 'thr_1');
      },
    );
  });

  it('hydrates cross-harness handoff via thread/inject_items and falls back to developerInstructions on error', async () => {
    const handoff = makeTestHandoff(
      'claude',
      '<constructive_handoff from="claude">Prior work summary</constructive_handoff>',
      [
        { role: 'user', text: 'Build auth' },
        { role: 'assistant', text: 'Auth built' },
      ],
    );

    await withCodexSession('full_flow', { chatId: 'chat-inject-ok', handoff }, async (session) => {
      const state = await inspectCodexState<{ injectItemsCalls: Array<{ items: unknown[] }> }>(
        session,
      );
      assert.equal(state.injectItemsCalls.length, 1);
      assert.deepEqual(state.injectItemsCalls[0].items, [
        { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Build auth' }] },
        {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'Auth built' }],
        },
      ]);
    });

    await withCodexSession(
      'inject_fail',
      { chatId: 'chat-inject-fb', systemPromptAppend: 'Base rules.', handoff },
      async (fbSession) => {
        const fbState = await inspectCodexState<{
          threadStartCalls: Array<{ developerInstructions?: string }>;
        }>(fbSession);
        assert.equal(fbState.threadStartCalls.length, 2);
        assert.equal(
          fbState.threadStartCalls[1].developerInstructions,
          'Base rules.\n\n<constructive_handoff from="claude">Prior work summary</constructive_handoff>',
        );
      },
    );
  });

  it('registers inProcessTools as dynamicTools and executes item/tool/call requests', async () => {
    const receivedInputs: Record<string, unknown>[] = [];
    const deployTool: LoopbackMcpTool = {
      name: 'constructive_deploy',
      description: 'Deploy to target environment',
      inputSchema: { type: 'object', properties: { env: { type: 'string' } }, required: ['env'] },
      async execute(input, ctx) {
        receivedInputs.push(input);
        ctx.reportProgress({ message: 'Uploading bundle...' });
        return { content: [{ type: 'text', text: `ok:${String(input.env)}` }] };
      },
    };
    await withCodexSession(
      'full_flow',
      { chatId: 'chat-dyn', inProcessTools: [deployTool] },
      async (session) => {
        const { result: res, rec } = await runRecordedTurn(session, 'TEST_DYNAMIC_TOOL', {
          turnId: 't-dyn',
        });
        assert.equal(res.finalText, 'Deployed: ok:staging');
        assert.deepEqual(receivedInputs, [{ env: 'staging' }]);
        assert.equal(rec.toolStarts[0].name, 'constructive_deploy');
        assert.equal(rec.toolUpdates.length, 1);
        assert.equal(rec.toolEnds[0].isError, false);
      },
    );
  });

  it('skips dynamicTools when mcpEndpoint is set, passes tool_timeout_sec=1800, and preserves mcpToolCall structuredContent', async () => {
    const fallbackTool: LoopbackMcpTool = {
      name: 'get_endpoints',
      description: 'List endpoints',
      inputSchema: { type: 'object', properties: {} },
      execute: async () => ({ content: [{ type: 'text', text: 'fallback' }] }),
    };
    await withCodexSession(
      'full_flow',
      {
        chatId: 'chat-mcp-dedupe',
        mcpEndpoint: {
          name: 'constructive',
          url: 'http://127.0.0.1:45556/mcp/route',
          token: 'tok-dedupe',
        },
        inProcessTools: [fallbackTool],
      },
      async (session) => {
        const state = await inspectCodexState<{
          threadStartCalls: Array<{ dynamicTools?: unknown }>;
          argv: string[];
        }>(session);
        assert.equal(state.threadStartCalls[0].dynamicTools, undefined);
        assert.ok(state.argv.includes('mcp_servers.constructive.tool_timeout_sec=1800'));

        const { rec } = await runRecordedTurn(session, 'TEST_MCP_STRUCTURED', {
          turnId: 't-struct',
        });
        assert.equal(rec.toolEnds.length, 3);
        assert.equal(rec.toolEnds[0].name, 'constructive:get_endpoints');
        assert.equal(rec.toolEnds[0].isError, false);
        assert.deepEqual(rec.toolEnds[0].details, {
          success: true,
          endpoints: [{ name: 'app', endpoint: 'http://127.0.0.1/graphql' }],
        });
        assert.equal(rec.toolEnds[1].name, 'constructive:ping');
        assert.deepEqual(rec.toolEnds[1].details, {
          server: 'constructive',
          tool: 'ping',
          durationMs: 5,
          status: 'completed',
        });
        assert.equal(rec.toolEnds[2].name, 'constructive:render_variants');
        assert.equal(rec.toolEnds[2].isError, true);
        assert.deepEqual(rec.toolEnds[2].output, {
          isError: true,
          content: [{ type: 'text', text: 'Invalid variants payload' }],
        });
      },
    );
  });

  it('handles command/file/permissions approvals, requestUserInput, elicitation, guardrails, and partner auth refresh', async () => {
    const driver = makeCodexDriver('full_flow', {
      evaluateGuard: (p) =>
        (p.tool_input as { command?: string }).command?.includes('.env')
          ? denyGuard('HARD-DENY-ENV', 'Reading .env is forbidden', 'Blocked .env')
          : { decision: 'allow' },
      chatgptAuthTokens: async ({ previousAccountId }) => ({
        accessToken: 'jwt-refreshed-123',
        chatgptAccountId: previousAccountId ?? 'acct_new',
        chatgptPlanType: 'enterprise',
      }),
    });

    await withDriverSession(
      driver,
      { chatId: 'chat-appr', cwd: tempDir, permissionMode: 'ask' },
      async (session) => {
        const seenApprovals: DriverApprovalRequest[] = [];
        const { result: res } = await runRecordedTurn(session, 'TEST_APPROVALS', {
          turnId: 't-appr',
          callbacks: {
            requestApproval: async (req) => {
              seenApprovals.push(req);
              if (req.kind === 'command' || req.kind === 'permission')
                return { approved: true, scope: 'session' };
              if (req.kind === 'file_change') return { approved: false, reason: 'No edits' };
              if (req.kind === 'question')
                return { approved: true, answers: { framework: 'Next.js' } };
              if (req.kind === 'elicitation')
                return { approved: true, updatedInput: { slug: 'my-app' } };
              return { approved: true };
            },
          },
        });
        assert.deepEqual(
          seenApprovals.map((a) => a.kind),
          ['command', 'file_change', 'permission', 'question', 'elicitation'],
        );
        assert.deepEqual(JSON.parse(res.finalText), {
          cmdDecision: { decision: 'acceptForSession' },
          guardDecision: { decision: 'decline' },
          fileDecision: { decision: 'decline' },
          permDecision: { permissions: { network: { enabled: true } }, scope: 'session' },
          inputDecision: { answers: { framework: { answers: ['Next.js'] } } },
          elicitDecision: { action: 'accept', content: { slug: 'my-app' }, _meta: null },
          authRefresh: {
            accessToken: 'jwt-refreshed-123',
            chatgptAccountId: 'acct_old',
            chatgptPlanType: 'enterprise',
          },
        });
      },
      false,
    );

    await withDriverSession(
      driver,
      { chatId: 'chat-full-guard', cwd: tempDir, permissionMode: 'full' },
      async (fullSession) => {
        const { result } = await runRecordedTurn(fullSession, 'TEST_FULL_MODE_GUARD', {
          turnId: 't-full-guard',
        });
        assert.equal(result.stopReason, 'error');
        assert.equal(result.errorMessage, 'Reading .env is forbidden');
      },
    );
  });

  it('auto-grants item/permissions/requestApproval in full mode while enforcing guardrails and keeping requestUserInput interactive', async () => {
    await withCodexSession(
      'full_flow',
      { chatId: 'chat-full-perm', permissionMode: 'ask' },
      async (session) => {
        await session.setPermissionMode?.('full');
        const seenApprovals: DriverApprovalRequest[] = [];
        const approvalCb = {
          requestApproval: async (req: DriverApprovalRequest) => {
            seenApprovals.push(req);
            return req.kind === 'question'
              ? { approved: true, answers: { target: 'Staging' } }
              : { approved: false, reason: 'Should not prompt in full mode' };
          },
        };

        const { result: res } = await runRecordedTurn(session, 'TEST_FULL_PERMISSIONS_APPROVAL', {
          turnId: 't-full-perm',
          callbacks: approvalCb,
        });
        assert.deepEqual(
          seenApprovals.map((a) => a.kind),
          ['question'],
        );
        assert.deepEqual(JSON.parse(res.finalText), {
          netPerm: { permissions: { network: { enabled: true } }, scope: 'turn' },
          envPerm: { permissions: {}, scope: 'turn' },
          inputDecision: { answers: { target: { answers: ['Staging'] } } },
        });

        await session.setPermissionMode?.('ask');
        seenApprovals.length = 0;
        const { result: askRes } = await runRecordedTurn(
          session,
          'TEST_FULL_PERMISSIONS_APPROVAL',
          { turnId: 't-ask-perm', callbacks: approvalCb },
        );
        assert.deepEqual(
          seenApprovals.map((a) => a.kind),
          ['permission', 'question'],
        );
        assert.deepEqual((JSON.parse(askRes.finalText) as Record<string, unknown>).netPerm, {
          permissions: {},
          scope: 'turn',
        });
      },
      {
        evaluateGuard: (payload) => {
          const inp = payload.tool_input as { file_path?: string; path?: string };
          const p = inp.file_path ?? inp.path ?? '';
          return p.endsWith('.env')
            ? denyGuard('HARD-DENY-ENV', 'Access to .env is forbidden', 'Blocked .env', p)
            : { decision: 'allow' };
        },
      },
    );
  });

  it('auto-approves remaining approvals after mid-turn switch to full mode without leaking prompts', async () => {
    await withCodexSession(
      'full_flow',
      { chatId: 'chat-mid-turn-yolo', permissionMode: 'ask' },
      async (session) => {
        const seen: string[] = [];
        const { result: res } = await runRecordedTurn(session, 'TEST_MID_TURN_YOLO_SWITCH', {
          turnId: 't-mid-yolo',
          callbacks: {
            requestApproval: async (req) => {
              seen.push(req.toolName);
              await session.setPermissionMode?.('full');
              return { approved: true, scope: 'once' };
            },
          },
        });
        assert.deepEqual(seen, ['commandExecution']);
        assert.deepEqual(JSON.parse(res.finalText), {
          firstCmd: { decision: 'accept' },
          secondCmd: { decision: 'accept' },
          fileAppr: { decision: 'accept' },
          permAppr: { permissions: { network: { enabled: true } }, scope: 'turn' },
        });
      },
    );
  });

  it('supports mid-turn turn/steer and AbortSignal turn/interrupt', async () => {
    await withCodexSession('full_flow', { chatId: 'chat-steer' }, async (session) => {
      assert.equal(await session.steer('idle'), false);

      const steerTurn = runRecordedTurn(session, 'WAIT_FOR_STEER_OR_ABORT', { turnId: 't-steer' });
      await sleep(20);
      assert.equal(await session.steer('Switch to minimal diff'), true);
      const { result: steerRes } = await steerTurn;
      assert.equal(steerRes.stopReason, 'stop');
      assert.equal(steerRes.finalText, 'Steered: Switch to minimal diff');

      const abortCtrl = new AbortController();
      const abortTurn = runRecordedTurn(session, 'WAIT_FOR_STEER_OR_ABORT', {
        turnId: 't-abort',
        signal: abortCtrl.signal,
      });
      await sleep(20);
      abortCtrl.abort();
      assert.equal((await abortTurn).result.stopReason, 'aborted');
    });
  });

  it('sends one interrupt when abort races the turn start response and notification', async () => {
    const abort = new AbortController();
    await withCodexSession('full_flow', {}, async (session) => {
      const { result } = await runRecordedTurn(session, 'WAIT_FOR_STEER_OR_ABORT', {
        signal: abort.signal,
      });
      assert.equal(result.stopReason, 'aborted');
      const state = await inspectCodexState<{ interruptCalls: unknown[] }>(session);
      assert.equal(state.interruptCalls.length, 1);
    }, {
      spawnClient: createMockCodexSpawner('full_flow', (prompt) => {
        if (prompt === 'WAIT_FOR_STEER_OR_ABORT') abort.abort();
      }),
    });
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
      { id: 'secret-hidden', displayName: 'Hidden', hidden: true },
      { model: 'gpt-6-luna', displayName: 'GPT-6-Luna', hidden: false, isDefault: true },
      { id: 'gpt-5.6-luna', displayName: 'Duplicate Should Be Ignored' },
      { id: 'text-only-codex', inputModalities: ['text'] },
    ];
    assert.deepEqual(mapCodexModelList(records), [
      makeTestModel('codex', 'gpt-6-luna', { name: 'GPT-6-Luna' }),
      makeTestModel('codex', 'gpt-5.6-luna', { name: 'GPT-5.6-Luna', contextWindow: 272_000 }),
      makeTestModel('codex', 'text-only-codex', { supportsImages: false }),
    ]);
  });

  it('probeCodexCliModels paginates model/list, guards cursor loops, and handles errors/ENOENT/timeouts cleanly', async () => {
    const probeScenario = (s: MockCodexScenario) =>
      probeCodexCliModels({ binaryPath: process.execPath, spawnClient: createMockCodexSpawner(s) });

    const paginated = await probeScenario('paginated_models');
    assert.ok(paginated);
    assert.deepEqual(modelIds(paginated), ['gpt-6-luna', 'gpt-5.6-luna', 'codex-text-only']);
    assert.deepEqual(
      [paginated[0].name, paginated[1].contextWindow, paginated[2].supportsImages],
      ['GPT-6-Luna', 272_000, false],
    );
    assert.deepEqual(modelIds((await probeScenario('looping_cursor')) ?? []), ['gpt-6-luna']);
    assert.equal(await probeScenario('error_models'), undefined);
    assert.equal(
      await probeCodexCliModels({
        binaryPath: join(tempDir, 'definitely-missing-codex'),
        timeoutMs: 500,
      }),
      undefined,
    );

    const t0 = Date.now();
    assert.equal(
      await probeCodexCliModels({
        binaryPath: process.execPath,
        args: [osProbeScriptPath],
        env: { MOCK_SCENARIO: 'hang_models' },
        timeoutMs: 150,
        killGraceMs: 100,
      }),
      undefined,
    );
    assert.ok(Date.now() - t0 < 2_000);
  });

  it('probe() wires ModelProbeCache, syncs createSession discovery, and stays hermetic when spawnClient is injected', async () => {
    let probeCalls = 0;
    const driver = makeCodexDriver('paginated_models', {
      probeBinaryVersion: async () => '0.179.0',
      env: { OPENAI_API_KEY: 'sk-test' },
      probeModels: async () => [
        makeTestModel('codex', ++probeCalls === 1 ? 'gpt-6-luna' : 'gpt-6.3-astra', {
          name: 'GPT',
        }),
      ],
    });

    assert.deepEqual(modelIds((await driver.probe()).models), ['gpt-6-luna']);
    assert.deepEqual(modelIds((await driver.probe()).models), ['gpt-6-luna']);
    assert.equal(probeCalls, 1);
    assert.deepEqual(modelIds((await driver.probe({ force: true })).models), ['gpt-6.3-astra']);
    assert.equal(probeCalls, 2);

    await withDriverSession(driver, { chatId: 'chat-cache-sync', cwd: tempDir }, async () => {
      for (
        let i = 0;
        i < 20 && !(await driver.listModels()).some((m) => m.id === 'codex-text-only');
        i++
      ) {
        await sleep(10);
      }
      assert.deepEqual(modelIds((await driver.probe()).models), [
        'gpt-6-luna',
        'gpt-5.6-luna',
        'codex-text-only',
      ]);
      assert.equal(probeCalls, 2);
    });

    let spawnClientCalls = 0;
    const hermeticStatus = await createCodexDriver({
      binaryPath: process.execPath,
      probeBinaryVersion: async () => '0.179.0',
      env: { OPENAI_API_KEY: 'sk-test' },
      spawnClient: (opts) => ((spawnClientCalls += 1), createMockCodexSpawner('full_flow')(opts)),
    }).probe();
    assert.equal(hermeticStatus.authState, 'ready');
    assert.equal(spawnClientCalls, 0);
    assert.ok(hermeticStatus.models.length >= 3);
  });

  it('preserves on-request approval in ask mode and separates consecutive agentMessage items', async () => {
    await withCodexSession(
      'full_flow',
      { chatId: 'chat-ask-and-sep', permissionMode: 'ask' },
      async (session) => {
        const state = await inspectCodexState<{
          threadStartCalls: Array<{ approvalPolicy: string; sandbox: string }>;
        }>(session);
        assert.equal(state.threadStartCalls[0].approvalPolicy, 'on-request');
        assert.equal(state.threadStartCalls[0].sandbox, 'workspace-write');

        const { result, rec } = await runRecordedTurn(session, 'TEST_MULTI_AGENT_MESSAGES', {
          turnId: 't-multi',
        });
        assert.equal(result.finalText, 'Checking workspace.\n\nDone!');
        assert.equal(rec.textDeltas.join(''), 'Checking workspace.\n\nDone!');
      },
    );
  });
});
