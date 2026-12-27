import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  type AcpDriverConfig,
  type AntigravityDriverOptions,
  createAcpDriver,
  createAntigravityDriver,
  detectAntigravityExecutorError,
  formatUnifiedDiff,
  mapThinkingLevelToOption,
  parseAntigravityModelsOutput,
  probeAntigravityCliModels,
} from '../src/drivers/drivers/acp-driver.js';
import { AcpRpcClient, AcpRpcError, type AcpRpcSpawnOptions } from '../src/drivers/drivers/acp-rpc.js';
import type {
  AgentDriverSession,
  DriverApprovalRequest,
  DriverSessionOptions,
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

// Real OS subprocess script for OS-level transport invariants (SIGTERM->SIGKILL, 8 KiB stderr ring, line overflow, crash, timeout).
const OS_RPC_PROBE_SCRIPT = String.raw`
import readline from 'node:readline';
if (process.env.IGNORE_SIGTERM === '1') { setInterval(() => {}, 10_000); process.on('SIGTERM', () => {}); }
const stderrBytes = Number(process.env.STDERR_BYTES ?? '0');
if (stderrBytes > 0) process.stderr.write('X'.repeat(stderrBytes - 10) + 'TAIL_END!\n');
readline.createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } }) + '\n');
  else if (msg.method === 'big_line') {
    process.stdout.write('{"jsonrpc":"2.0","method":"session/update","params":{"blob":"' + 'A'.repeat(2048) + '"}}\n');
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n');
  } else if (msg.method === 'crash') { process.stderr.write('fatal mock crash\n'); process.exit(42); }
});
`;

type MockAcpOptions = {
  mode?: 'antigravity' | 'standard-system-prompt' | 'plain';
  failResume?: boolean;
  omitResumeSessionId?: boolean;
  disableImages?: boolean;
  modeViaConfigOnly?: boolean;
  bothModes?: boolean;
  rejectAutoMode?: boolean;
  noAutoMode?: boolean;
};

const STD_PERM_OPTS = [
  { optionId: 'opt_allow_once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'opt_allow_always', name: 'Allow always', kind: 'allow_always' },
  { optionId: 'opt_reject_once', name: 'Reject', kind: 'reject_once' },
];

const PERM_SCENARIOS: Record<
  string,
  { toolCall: Record<string, unknown>; options: Array<Record<string, string>> }
> = {
  __PERMISSION_MCP__: {
    toolCall: {
      toolCallId: 'tc_mcp_perm',
      title: 'mcp__constructive__plan_app',
      kind: 'other',
      rawInput: { name: 'crm' },
    },
    options: STD_PERM_OPTS,
  },
  __PERMISSION_NO_ALLOW_OPT__: {
    toolCall: {
      toolCallId: 'tc_no_allow',
      title: 'Custom prompt without allow option',
      kind: 'other',
      rawInput: {},
    },
    options: [{ optionId: 'opt_reject_once', name: 'Reject', kind: 'reject_once' }],
  },
  __PERMISSION_ALLOW__: {
    toolCall: {
      toolCallId: 'tc_perm',
      title: 'Run npm test',
      kind: 'execute',
      rawInput: { command: 'npm test' },
    },
    options: STD_PERM_OPTS,
  },
};

const STREAM_ALL_UPDATES: Record<string, unknown>[] = [
  { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Plan: ' } },
  { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'edit file.' } },
  {
    sessionUpdate: 'tool_call',
    toolCallId: 'tc_1',
    title: 'edit_file',
    kind: 'edit',
    status: 'in_progress',
    rawInput: { path: 'src/app.ts' },
  },
  {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tc_1',
    status: 'in_progress',
    content: [{ type: 'content', content: { type: 'text', text: 'writing...' } }],
  },
  {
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
  {
    sessionUpdate: 'usage_update',
    used: 4200,
    size: 1_000_000,
    cost: { amount: 0.015, currency: 'USD' },
  },
  { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done ' } },
  { sessionUpdate: 'agent_message', content: { type: 'text', text: 'updating!' } },
];

const LATE_TOOL_UPDATES: Record<string, unknown>[] = [
  {
    sessionUpdate: 'tool_call',
    toolCallId: 'tc_late_meta',
    kind: 'other',
    status: 'in_progress',
    rawInput: { name: 'crm' },
  },
  {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tc_late_meta',
    status: 'in_progress',
    _meta: { toolName: 'mcp__constructive__plan_app' },
    content: [{ type: 'content', content: { type: 'text', text: 'planning...' } }],
  },
  {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tc_late_meta',
    status: 'completed',
    rawOutput: { approved: true },
  },
  { sessionUpdate: 'tool_call', toolCallId: 'tc_late_title', kind: 'other', status: 'in_progress' },
  {
    sessionUpdate: 'tool_call_update',
    toolCallId: 'tc_late_title',
    title: 'mcp__constructive__get_endpoints',
    status: 'completed',
    rawOutput: { endpoints: [] },
  },
];

const ELICIT_SCHEMA = {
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
};

function createMockAcpSpawner(
  opts: MockAcpOptions = {},
): NonNullable<AcpDriverConfig['spawnClient']> {
  const mode = opts.mode ?? 'antigravity';
  const select = (
    id: string,
    name: string,
    currentValue: string,
    items: Array<[string, string]>,
  ) => ({
    id,
    name,
    category: id,
    type: 'select',
    currentValue,
    options: items.map(([value, label]) => ({ value, name: label })),
  });
  const buildConfigOptions = (m = 'gemini-4-neon', t = 'high', md = 'default') => [
    select('model', 'Model', m, [
      ['gemini-4-neon', 'Gemini 4 Neon'],
      ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
    ]),
    select('thought_level', 'Thinking Level', t, [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra'],
    ]),
    ...(opts.modeViaConfigOnly || opts.bothModes
      ? [
        select('mode', 'Mode', md, [
          ['default', 'Default'],
          ['accept-edits', 'Accept edits'],
          ['auto', 'Auto'],
        ]),
      ]
      : []),
  ];

  const agentCapabilities: Record<string, unknown> = {
    loadSession: true,
    promptCapabilities: { image: !opts.disableImages, audio: false, embeddedContext: true },
    sessionCapabilities: {
      resume: {},
      close: {},
      additionalDirectories: {},
      ...(mode === 'standard-system-prompt' ? { systemPrompt: { mode: { append: true } } } : {}),
    },
    mcpCapabilities: { http: true },
    ...(mode === 'antigravity'
      ? { _meta: { antigravity: { tier: true, systemPrompt: { append: true }, turnUsage: true } } }
      : {}),
  };

  return (_command, _args, rpcOpts: AcpRpcSpawnOptions) => {
    let seq = 1;
    let initParams: unknown = null;
    const sessions = new Map<
      string,
      { params: unknown; kind: string; model: string; thought: string; mode: string }
    >();
    const configHistory: unknown[] = [];
    const modeHistory: unknown[] = [];
    const promptsBySession = new Map<string, unknown[]>();
    const closedSessions: string[] = [];
    const activePrompts = new Map<
      string,
      {
        hangOnCancel: boolean;
        onSteer?: (text: string, steerId: string | number) => void;
        finishCancelled: () => void;
      }
    >();

    const child = createInProcessRpcChild(async (msg, ctx) => {
      const { id, method, params = {} } = msg;
      const emit = (sid: string, update: Record<string, unknown>) =>
        ctx.notify('session/update', { sessionId: sid, update });
      const sendText = (sid: string, text: string) =>
        emit(sid, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });

      if (method === 'initialize' && id !== undefined) {
        initParams = params;
        return ctx.sendResult(id, {
          protocolVersion: 1,
          agentInfo: { name: 'Mock ACP Server', version: '1.5.32-mock' },
          agentCapabilities,
          authMethods: [
            { id: 'oauth-personal', name: 'Continue with Google' },
            { id: 'terminal-login', name: 'Terminal login', type: 'terminal', args: ['--login'] },
          ],
        });
      }
      const openSess = (sid: string, kind: string, p: unknown) =>
        sessions.set(sid, {
          params: p,
          kind,
          model: 'gemini-4-neon',
          thought: 'high',
          mode: 'default',
        });

      if (method === 'session/new' && id !== undefined) {
        const sid = `sess_${seq++}`;
        openSess(sid, 'new', params);
        const availableModes = [
          { id: 'default', name: 'Default' },
          { id: 'accept-edits', name: 'Accept edits' },
          ...(!opts.noAutoMode ? [{ id: 'auto', name: 'Auto' }] : []),
        ];
        return ctx.sendResult(id, {
          sessionId: sid,
          configOptions: buildConfigOptions(),
          ...(!opts.modeViaConfigOnly
            ? { modes: { currentModeId: 'default', availableModes } }
            : {}),
        });
      }
      if (method === 'session/resume' && id !== undefined) {
        if (opts.failResume) return ctx.sendError(id, -32002, 'Session not found');
        const sid = String(params.sessionId);
        openSess(sid, 'resume', params);
        return ctx.sendResult(id, {
          configOptions: buildConfigOptions(),
          ...(!opts.omitResumeSessionId ? { sessionId: sid } : {}),
        });
      }
      if (method === 'session/set_config_option' && id !== undefined) {
        configHistory.push(params);
        const sess = sessions.get(String(params.sessionId));
        if (sess) {
          if (params.configId === 'model') sess.model = String(params.value);
          if (params.configId === 'thought_level') sess.thought = String(params.value);
          if (params.configId === 'mode') sess.mode = String(params.value);
        }
        return ctx.sendResult(id, {
          configOptions: buildConfigOptions(sess?.model, sess?.thought, sess?.mode),
        });
      }
      if (method === 'session/set_mode' && id !== undefined) {
        if (opts.modeViaConfigOnly) return ctx.sendError(id, -32601, 'Method not found');
        if ((opts.noAutoMode || opts.rejectAutoMode) && params.modeId === 'auto') {
          return ctx.sendError(id, -32602, 'Unsupported mode: auto');
        }
        modeHistory.push(params);
        const sess = sessions.get(String(params.sessionId));
        if (sess) sess.mode = String(params.modeId);
        return ctx.sendResult(id, {});
      }
      if (method === 'session/close' && id !== undefined) {
        closedSessions.push(String(params.sessionId));
        return ctx.sendResult(id, {});
      }
      if (method === 'session/cancel') {
        const active = activePrompts.get(String(params.sessionId));
        if (active && !active.hangOnCancel) {
          activePrompts.delete(String(params.sessionId));
          active.finishCancelled();
        }
        return;
      }
      if (method !== 'session/prompt' || id === undefined) {
        if (id !== undefined) ctx.sendError(id, -32601, `Unknown method: ${method}`);
        return;
      }

      const sid = String(params.sessionId);
      const promptBlocks = Array.isArray(params.prompt) ? params.prompt : [];
      const history = promptsBySession.get(sid) ?? [];
      history.push(promptBlocks);
      promptsBySession.set(sid, history);
      const firstText = String((promptBlocks[0] as { text?: string } | undefined)?.text ?? '');

      if (firstText.includes('__INSPECT__')) {
        sendText(
          sid,
          JSON.stringify({
            initParams,
            sessionOpen: sessions.get(sid),
            configHistory,
            modeHistory,
            prompts: history,
            closedSessions,
          }),
        );
        return ctx.sendResult(id, { stopReason: 'end_turn' });
      }
      if (firstText.includes('__STREAM_ALL__')) {
        for (const u of STREAM_ALL_UPDATES) emit(sid, u);
        return ctx.sendResult(id, {
          stopReason: 'end_turn',
          usage: {
            inputTokens: 1200,
            outputTokens: 300,
            cachedReadTokens: 400,
            thoughtTokens: 150,
            totalTokens: 1650,
          },
        });
      }
      if (firstText.includes('__LATE_TOOL_NAME__')) {
        for (const u of LATE_TOOL_UPDATES) emit(sid, u);
        return ctx.sendResult(id, { stopReason: 'end_turn' });
      }
      const permKey =
        Object.keys(PERM_SCENARIOS).find((k) => firstText.includes(k)) ??
        (firstText.includes('__PERMISSION_DENY__') ? '__PERMISSION_ALLOW__' : undefined);
      if (permKey) {
        sendText(
          sid,
          `PERM:${JSON.stringify(await ctx.requestClient('session/request_permission', { sessionId: sid, ...PERM_SCENARIOS[permKey] }))}`,
        );
        return ctx.sendResult(id, { stopReason: 'end_turn' });
      }
      if (firstText.includes('__ELICIT__')) {
        sendText(
          sid,
          `ELICIT:${JSON.stringify(await ctx.requestClient('elicitation/create', { sessionId: sid, message: 'Select deploy target', requestedSchema: ELICIT_SCHEMA }))}`,
        );
        return ctx.sendResult(id, { stopReason: 'end_turn' });
      }
      for (const [token, text, stopReason] of [
        ['__EXECUTOR_ERROR__', '⚠ agent executor error: invalid tool declaration', 'end_turn'],
        ['__CONNECTION_LOST__', 'Agent connection was lost while streaming.', 'end_turn'],
        ['__REFUSAL__', 'Quota exhausted', 'refusal'],
      ] as const) {
        if (firstText.includes(token)) {
          sendText(sid, text);
          return ctx.sendResult(id, { stopReason });
        }
      }
      if (firstText.includes('__STEER_START__')) {
        sendText(sid, 'working...');
        activePrompts.set(sid, {
          hangOnCancel: false,
          onSteer: (steerText, steerId) => {
            sendText(sid, ` steered:${steerText}`);
            ctx.sendResult(steerId, { stopReason: 'end_turn' });
            ctx.sendResult(id, { stopReason: 'end_turn' });
          },
          finishCancelled: () => ctx.sendResult(id, { stopReason: 'cancelled' }),
        });
        return;
      }
      const active = activePrompts.get(sid);
      if (active?.onSteer) {
        activePrompts.delete(sid);
        return active.onSteer(firstText, id);
      }
      if (firstText.includes('__WAIT_CANCEL__') || firstText.includes('__HANG_CANCEL__')) {
        const hang = firstText.includes('__HANG_CANCEL__');
        sendText(sid, hang ? 'hanging' : 'started');
        activePrompts.set(sid, {
          hangOnCancel: hang,
          finishCancelled: () => !hang && ctx.sendResult(id, { stopReason: 'cancelled' }),
        });
        return;
      }
      sendText(sid, `echo:${firstText}`);
      return ctx.sendResult(id, { stopReason: 'end_turn' });
    });

    return new AcpRpcClient(child, rpcOpts);
  };
}

let tempDir: string;
let osProbeScriptPath: string;

const makeMockAgy = (mockOpts?: MockAcpOptions, driverOpts?: AntigravityDriverOptions) =>
  createAntigravityDriver({
    binaryPath: process.execPath,
    spawnClient: createMockAcpSpawner(mockOpts),
    ...driverOpts,
  });

const withMockAgySession = <T>(
  mockOpts: MockAcpOptions | undefined,
  sessionOpts: Partial<DriverSessionOptions>,
  fn: Parameters<typeof withDriverSession<T>>[2],
  driverOpts?: AntigravityDriverOptions,
) =>
    withDriverSession(
      makeMockAgy(mockOpts, driverOpts),
      { chatId: 'chat-acp', cwd: tempDir, ...sessionOpts },
      fn,
    );

const inspectSession = async (
  sess: AgentDriverSession,
  opts?: Parameters<typeof runRecordedTurn>[2],
) => {
  const { result, rec } = await runRecordedTurn(sess, '__INSPECT__', opts);
  return { result, rec, inspected: JSON.parse(result.finalText) };
};

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'constructive-acp-test-'));
  osProbeScriptPath = path.join(tempDir, 'os-rpc-probe.mjs');
  await writeFile(osProbeScriptPath, OS_RPC_PROBE_SCRIPT, 'utf8');
});

afterAll(async () => {
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

describe('AcpRpcClient (real subprocess OS-level invariants)', () => {
  test('enforces max stderr tail buffer (8 KiB) and cleans up on SIGTERM-ignoring process via SIGKILL', async () => {
    const rpc = AcpRpcClient.spawn(process.execPath, [osProbeScriptPath], {
      env: { ...process.env, IGNORE_SIGTERM: '1', STDERR_BYTES: String(16 * 1024) },
      maxStderrBytes: 8 * 1024,
      closeGraceMs: 120,
    });
    assert.equal(
      (await rpc.request<{ protocolVersion: number }>('initialize', { protocolVersion: 1 }))
        .protocolVersion,
      1,
    );
    await sleep(30);
    assert.ok(Buffer.byteLength(rpc.stderr, 'utf8') <= 8 * 1024);
    assert.ok(rpc.stderr.endsWith('TAIL_END!\n'));

    const t0 = Date.now();
    await rpc.close();
    assert.ok(Date.now() - t0 >= 100, 'expected SIGTERM grace before SIGKILL');
    assert.equal(rpc.isClosed, true);
  });

  test('enforces max line byte guard, rejects pending RPCs on process crash, and enforces per-request timeout', async () => {
    for (const [method, spawnOpts, reqOpts, expected] of [
      ['big_line', { maxLineBytes: 1024 }, {}, ['exceeded maximum size']],
      ['crash', {}, {}, ['exited with code 42', 'fatal mock crash']],
      ['hang_forever', {}, { timeoutMs: 80 }, ['timed out']],
    ] as Array<[string, AcpRpcSpawnOptions, { timeoutMs?: number }, string[]]>) {
      const rpc = AcpRpcClient.spawn(process.execPath, [osProbeScriptPath], spawnOpts);
      await rpc.request('initialize', { protocolVersion: 1 });
      await assert.rejects(
        rpc.request(method, {}, reqOpts),
        (err: unknown) =>
          err instanceof AcpRpcError && expected.every((s) => err.message.includes(s)),
      );
      await rpc.close();
    }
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
    for (const [level, list, expected] of [
      ['max', choices, 'xhigh'],
      ['xhigh', choices, 'xhigh'],
      ['minimal', choices, 'low'],
      ['off', choices, undefined],
      ['off', [{ value: 'none', name: 'None' }, ...choices], 'none'],
    ] as const) {
      assert.equal(mapThinkingLevelToOption(level, list), expected);
    }
  });

  test('detectAntigravityExecutorError identifies silent proxy/executor errors', () => {
    for (const bad of [
      '⚠ agent executor error: bad schema',
      'Agent connection was lost unexpectedly',
      'Agent execution error: HTTP 502',
    ]) {
      assert.ok(detectAntigravityExecutorError(bad));
    }
    assert.equal(detectAntigravityExecutorError('All tests passed.'), undefined);
  });

  test('formatUnifiedDiff creates readable unified diff hunks', () => {
    const diff = formatUnifiedDiff('src/a.ts', 'const a = 1;\n', 'const a = 2;\n');
    for (const snippet of ['--- a/src/a.ts', '+++ b/src/a.ts', '-const a = 1;', '+const a = 2;']) {
      assert.ok(diff.includes(snippet));
    }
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

    assert.deepEqual(
      parseAntigravityModelsOutput(sampleStdout),
      (
        [
          ['gemini-4-neon', 'Gemini Neon', 1_000_000],
          ['gemini-helium', 'Gemini Helium', 1_000_000],
          ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)', 1_000_000],
          ['gemini-pro-orchestrator', 'Orchestrator (Carbon)', 1_000_000],
          ['claude-opus-5-5', 'Claude Opus 5.5', 200_000],
          ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 200_000],
        ] as const
      ).map(([id, name, contextWindow]) =>
        makeTestModel('antigravity', id, { name, contextWindow }),
      ),
    );

    assert.deepEqual(
      parseAntigravityModelsOutput(
        `⠋ Loading...\r${esc}[2Kgemini-helium-xhigh\tGemini Helium (Extra High)\n`,
      ).map(({ id, name }) => ({ id, name })),
      [{ id: 'gemini-helium', name: 'Gemini Helium' }],
    );
    assert.deepEqual(
      parseAntigravityModelsOutput('Fetching available models...\nNot logged in.\n'),
      [],
    );
    assert.deepEqual(
      parseAntigravityModelsOutput(
        'qwen-max\tQwen Max\r\r\ngemini-helium-high\tGemini Helium (High)\r\r\ngemini-helium-low\tGemini Helium (Low)\ngemini-4-hydrogen-high\tGemini Hydrogen (High)\r',
      ).map(({ id, name }) => ({ id, name })),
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
    assert.deepEqual(
      [status.id, status.name, status.installed, status.authState],
      ['antigravity', 'Antigravity', false, 'not_installed'],
    );
    const models = await driver.listModels();
    assert.ok(models.length >= 3);
    for (const m of models) {
      assert.equal(m.harness, 'antigravity');
      assert.equal(m.harnessName, 'Antigravity');
      assert.equal(m.provider, 'harness:antigravity');
    }
  });

  test('handshake, session/new, MCP eager config, _meta.antigravity.systemPrompt.append, handoff, and initial config options', async () => {
    await withMockAgySession(
      undefined,
      {
        chatId: 'chat-1',
        model: { provider: 'harness:antigravity', id: 'claude-sonnet-5-5' },
        thinkingLevel: 'max',
        permissionMode: 'workspace',
        systemPromptAppend: 'Follow Constructive workspace conventions.',
        handoff: makeTestHandoff('claude', 'Prior thread migrated auth schema.', [
          { role: 'user', text: 'Migrate auth schema' },
        ]),
        mcpEndpoint: {
          name: 'constructive',
          url: 'http://127.0.0.1:43123/mcp/tok',
          token: 'secret-token',
          eager: true,
        },
        additionalDirs: ['/tmp/extra'],
      },
      async (session, driver) => {
        const ref = session.getExternalSessionRef();
        assert.ok(ref && ref.sessionId.startsWith('sess_'));
        assert.equal(ref.harness, 'antigravity');
        assert.equal(ref.hostMachineId, 'machine-1');

        const models = await driver.listModels();
        assert.deepEqual(modelIds(models), ['gemini-4-neon', 'claude-sonnet-5-5']);
        assert.equal(models[0].provider, 'harness:antigravity');

        const { result, rec, inspected } = await inspectSession(session, {
          turnId: 'turn-1',
          images: [{ data: 'iVBORw0KGgo=', mimeType: 'image/png' }],
        });
        assert.equal(result.stopReason, 'stop');
        assert.equal(rec.sessionRefs.length, 1);
        assert.equal(rec.sessionRefs[0].sessionId, ref.sessionId);
        assert.equal(inspected.initParams.protocolVersion, 1);
        assert.deepEqual(inspected.initParams.clientCapabilities, {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          auth: { terminal: true },
          session: { notices: {} },
        });
        assert.equal(inspected.initParams.clientInfo.name, 'constructive');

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
        const appended: string = openParams._meta.antigravity.systemPrompt.append;
        assert.ok(appended.includes('Follow Constructive workspace conventions.'));
        assert.ok(appended.includes('Prior thread migrated auth schema.'));
        assert.deepEqual(openParams.additionalDirectories, ['/tmp/extra']);
        assert.deepEqual(inspected.configHistory, [
          { sessionId: ref.sessionId, configId: 'model', value: 'claude-sonnet-5-5' },
          { sessionId: ref.sessionId, configId: 'thought_level', value: 'xhigh' },
        ]);
        assert.deepEqual(inspected.modeHistory, [
          { sessionId: ref.sessionId, modeId: 'accept-edits' },
        ]);
        assert.equal(inspected.prompts[0].length, 2);
        assert.equal(inspected.prompts[0][1].type, 'image');
        assert.equal(inspected.prompts[0][1].mimeType, 'image/png');
      },
      { hostMachineId: 'machine-1' },
    );
  });

  test('standard ACP systemPrompt delivery and fallback first-prompt prefix when unadvertised', async () => {
    await withDriverSession(
      createAcpDriver({
        id: 'acp:standard',
        command: process.execPath,
        spawnClient: createMockAcpSpawner({
          mode: 'standard-system-prompt',
          modeViaConfigOnly: true,
        }),
      }),
      {
        chatId: 'chat-std',
        cwd: tempDir,
        permissionMode: 'full',
        systemPromptAppend: 'Standard append instructions',
      },
      async (sess) => {
        const { inspected } = await inspectSession(sess, { turnId: 't1' });
        assert.deepEqual(inspected.sessionOpen.params.systemPrompt, {
          mode: 'append',
          content: [{ type: 'text', text: 'Standard append instructions' }],
        });
        assert.deepEqual(inspected.configHistory, [
          { sessionId: sess.id, configId: 'mode', value: 'auto' },
        ]);
      },
    );

    await withDriverSession(
      createAcpDriver({
        id: 'acp:plain',
        command: process.execPath,
        spawnClient: createMockAcpSpawner({ mode: 'plain', disableImages: true }),
      }),
      { chatId: 'chat-plain', cwd: tempDir, systemPromptAppend: 'Fallback instructions' },
      async (sess) => {
        assert.equal(sess.capabilities.images, false);
        const { inspected } = await inspectSession(sess, {
          turnId: 't1',
          images: [{ data: 'AAAA', mimeType: 'image/png' }],
        });
        assert.equal(inspected.prompts[0].length, 1);
        assert.ok(inspected.prompts[0][0].text.includes('Fallback instructions'));
        assert.ok(inspected.prompts[0][0].text.includes('__INSPECT__'));
        assert.equal(
          (await runRecordedTurn(sess, 'second turn', { turnId: 't2' })).result.finalText,
          'echo:second turn',
        );
      },
    );
  });

  test('session/resume succeeds (even when response omits sessionId) and falls back to session/new with handoff on error', async () => {
    await withMockAgySession(
      { omitResumeSessionId: true },
      {
        chatId: 'chat-resume',
        resumeRef: { harness: 'antigravity', sessionId: 'existing-native-id' },
        systemPromptAppend: 'Base rule',
        handoff: makeTestHandoff('antigravity', 'Fallback handoff summary'),
      },
      async (sess) => {
        assert.equal(sess.getExternalSessionRef()?.sessionId, 'existing-native-id');
        const { inspected } = await inspectSession(sess, { turnId: 't1' });
        assert.equal(inspected.sessionOpen.kind, 'resume');
        assert.equal(
          inspected.sessionOpen.params._meta.antigravity.systemPrompt.append,
          'Base rule',
        );
      },
    );

    await withMockAgySession(
      { failResume: true },
      {
        chatId: 'chat-fallback',
        resumeRef: { harness: 'antigravity', sessionId: 'stale-session-id' },
        systemPromptAppend: 'Base rule',
        handoff: makeTestHandoff('antigravity', 'Recovered transcript summary'),
      },
      async (sess) => {
        assert.notEqual(sess.getExternalSessionRef()?.sessionId, 'stale-session-id');
        assert.ok(sess.getExternalSessionRef()?.sessionId.startsWith('sess_'));
        const { inspected } = await inspectSession(sess, { turnId: 't1' });
        assert.equal(inspected.sessionOpen.kind, 'new');
        assert.ok(
          inspected.sessionOpen.params._meta.antigravity.systemPrompt.append.includes(
            'Recovered transcript summary',
          ),
        );
      },
    );
  });

  test('streams text, thoughts, tool start/update/end, inline diffs, context usage, and turn usage', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-stream' }, async (sess) => {
      const { result: res, rec } = await runRecordedTurn(sess, '__STREAM_ALL__', {
        turnId: 'turn-stream',
      });
      assert.deepEqual(
        [res.stopReason, res.finalText, res.finalThinking],
        ['stop', 'Done updating!', 'Plan: edit file.'],
      );
      assert.deepEqual(rec.textDeltas, ['Done ', 'updating!']);
      assert.deepEqual(rec.thinkingDeltas, ['Plan: ', 'edit file.']);
      assert.deepEqual(rec.toolStarts, [
        { id: 'tc_1', name: 'edit_file', input: { path: 'src/app.ts' } },
      ]);
      assert.deepEqual(
        [
          rec.toolUpdates.length,
          rec.toolUpdates[0].partialResult,
          rec.diffs.length,
          rec.diffs[0].path,
          rec.diffs[0].unifiedDiff.includes('-export const x = 1;'),
          rec.diffs[0].unifiedDiff.includes('+export const x = 2;'),
          rec.toolEnds.length,
          rec.toolEnds[0].id,
          rec.toolEnds[0].isError,
          rec.toolEnds[0].diff?.includes('+export const x = 2;'),
        ],
        [1, 'writing...', 1, 'src/app.ts', true, true, 1, 'tc_1', false, true],
      );
      assert.deepEqual(rec.toolEnds[0].output, { ok: true });
      assert.deepEqual(rec.contextUsages, [
        { tokens: 4200, contextWindow: 1_000_000, percent: 0.4 },
      ]);
      assert.deepEqual(sess.getContextUsage?.(), rec.contextUsages[0]);
      assert.deepEqual(res.usage, {
        inputTokens: 1200,
        outputTokens: 300,
        cacheReadTokens: 400,
        thinkingTokens: 150,
        totalTokens: 1650,
        costUsd: 0.015,
      });
    });
  });

  test('handles session/request_permission (allow_once, allow_always, reject_once, and guard denial)', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-perm' }, async (sess) => {
      for (const [prompt, decision, expectedOpt] of [
        ['__PERMISSION_ALLOW__', { approved: true, scope: 'once' as const }, 'opt_allow_once'],
        ['__PERMISSION_ALLOW__', { approved: true, scope: 'session' as const }, 'opt_allow_always'],
        ['__PERMISSION_DENY__', { approved: false, reason: 'No shell' }, 'opt_reject_once'],
      ] as const) {
        const { result } = await runRecordedTurn(sess, prompt, {
          callbacks: { requestApproval: async () => decision },
        });
        assert.ok(result.finalText.includes(`"optionId":"${expectedOpt}"`));
      }
    });

    let promptCalled = false;
    await withMockAgySession(
      undefined,
      { chatId: 'chat-guard' },
      async (sess) => {
        const { result } = await runRecordedTurn(sess, '__PERMISSION_ALLOW__', {
          callbacks: { requestApproval: async () => ((promptCalled = true), { approved: true }) },
        });
        assert.equal(promptCalled, false);
        assert.ok(result.finalText.includes('"optionId":"opt_reject_once"'));
      },
      { evaluateGuard: () => denyGuard('no-exec', 'Blocked by guardrail', 'Blocked') },
    );
  });

  test('auto-approves session/request_permission in full mode (even without server auto mode), supports mid-session switching, enforces guardrails, and falls back when no allow option exists', async () => {
    const noAutoDriver = makeMockAgy({ noAutoMode: true });
    try {
      const prompted: DriverApprovalRequest[] = [];
      const approvalCb = {
        requestApproval: async (req: DriverApprovalRequest) => {
          prompted.push(req);
          return req.kind === 'question'
            ? { approved: true, answers: { env: 'Local' } }
            : { approved: false, reason: 'Fallback prompt invoked' };
        },
      };

      await withDriverSession(
        noAutoDriver,
        { chatId: 'chat-acp-full', cwd: tempDir, permissionMode: 'full' },
        async (fullSess) => {
          for (const prompt of ['__PERMISSION_MCP__', '__PERMISSION_ALLOW__']) {
            const { result } = await runRecordedTurn(fullSess, prompt, { callbacks: approvalCb });
            assert.equal(prompted.length, 0);
            assert.ok(result.finalText.includes('"optionId":"opt_allow_once"'));
          }
          const { result: elicitRes } = await runRecordedTurn(fullSess, '__ELICIT__', {
            callbacks: approvalCb,
          });
          assert.deepEqual(
            prompted.map((r) => r.kind),
            ['question'],
          );
          assert.equal(elicitRes.finalText, 'ELICIT:{"action":"accept","content":{"env":"local"}}');

          prompted.length = 0;
          const { result: noAllowRes } = await runRecordedTurn(
            fullSess,
            '__PERMISSION_NO_ALLOW_OPT__',
            { callbacks: approvalCb },
          );
          assert.equal(prompted.length, 1);
          assert.ok(noAllowRes.finalText.includes('"optionId":"opt_reject_once"'));
        },
        false,
      );

      await withDriverSession(
        noAutoDriver,
        { chatId: 'chat-acp-switch', cwd: tempDir, permissionMode: 'ask' },
        async (switchSess) => {
          for (const [nextMode, expectedPrompts, expectedOpt] of [
            [undefined, 1, 'opt_reject_once'],
            ['full', 0, 'opt_allow_once'],
            ['ask', 1, 'opt_reject_once'],
          ] as const) {
            if (nextMode) await switchSess.setPermissionMode?.(nextMode);
            prompted.length = 0;
            const { result } = await runRecordedTurn(switchSess, '__PERMISSION_MCP__', {
              callbacks: approvalCb,
            });
            assert.equal(prompted.length, expectedPrompts);
            assert.ok(result.finalText.includes(`"optionId":"${expectedOpt}"`));
          }
        },
        false,
      );
    } finally {
      await noAutoDriver.dispose?.();
    }

    let guardPromptCalled = false;
    await withMockAgySession(
      { noAutoMode: true },
      { chatId: 'chat-acp-full-guard', permissionMode: 'full' },
      async (sess) => {
        const { result } = await runRecordedTurn(sess, '__PERMISSION_ALLOW__', {
          callbacks: {
            requestApproval: async () => ((guardPromptCalled = true), { approved: true }),
          },
        });
        assert.equal(guardPromptCalled, false);
        assert.ok(result.finalText.includes('"optionId":"opt_reject_once"'));
      },
      {
        evaluateGuard: ({ toolName }) =>
          toolName.includes('npm test')
            ? denyGuard('hard-deny', 'Blocked by guardrail in full mode', 'Blocked')
            : { decision: 'allow' },
      },
    );
  });

  test('downgrades server mode cleanly when both modes and configOptions expose mode, and does not poison full mode on RPC rejection', async () => {
    await withMockAgySession(
      { bothModes: true },
      { chatId: 'chat-acp-both-modes', permissionMode: 'ask' },
      async (sess) => {
        await sess.setPermissionMode?.('full');
        await sess.setPermissionMode?.('ask');
        const { inspected } = await inspectSession(sess);
        assert.deepEqual(
          (inspected.modeHistory as Array<{ modeId: string }>).map((m) => m.modeId),
          ['auto', 'default'],
        );
      },
    );

    await withMockAgySession(
      { rejectAutoMode: true },
      { chatId: 'chat-acp-reject-auto', permissionMode: 'ask' },
      async (sess) => {
        await assert.rejects(() => sess.setPermissionMode!('full'), /Unsupported mode: auto/);
        let prompted = 0;
        const { result } = await runRecordedTurn(sess, '__PERMISSION_MCP__', {
          callbacks: {
            requestApproval: async () => (
              (prompted += 1),
              { approved: false, reason: 'still in ask mode' }
            ),
          },
        });
        assert.equal(prompted, 1);
        assert.ok(result.finalText.includes('"optionId":"opt_reject_once"'));
      },
    );
  });

  test('handles ACP elicitation questions (accept & decline)', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-elicit' }, async (sess) => {
      let seenReq: DriverApprovalRequest | undefined;
      const { result: resAccept } = await runRecordedTurn(sess, '__ELICIT__', {
        callbacks: {
          requestApproval: async (req) => (
            (seenReq = req),
            { approved: true, answers: { env: 'Preview' } }
          ),
        },
      });
      assert.equal(seenReq?.kind, 'question');
      assert.equal(seenReq?.questions?.[0].id, 'env');
      assert.deepEqual(seenReq?.questions?.[0].options, [
        { label: 'Local', description: undefined },
        { label: 'Preview', description: undefined },
      ]);
      assert.equal(resAccept.finalText, 'ELICIT:{"action":"accept","content":{"env":"preview"}}');

      const { result: resDecline } = await runRecordedTurn(sess, '__ELICIT__', {
        callbacks: { requestApproval: async () => ({ approved: false }) },
      });
      assert.equal(resDecline.finalText, 'ELICIT:{"action":"decline"}');
    });
  });

  test('surfaces Antigravity silent executor errors and stopReason refusal cleanly', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-err' }, async (sess) => {
      for (const [prompt, stopReason, msgSubstr] of [
        ['__EXECUTOR_ERROR__', 'error', 'agent executor error'],
        ['__CONNECTION_LOST__', 'error', 'Agent connection was lost'],
        ['__REFUSAL__', 'refusal', 'Quota exhausted'],
      ] as const) {
        const { result } = await runRecordedTurn(sess, prompt);
        assert.equal(result.stopReason, stopReason);
        assert.ok(result.errorMessage?.includes(msgSubstr));
      }
    });
  });

  test('supports mid-turn steering via concurrent session/prompt', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-steer' }, async (sess) => {
      assert.equal(sess.steer('idle steer'), false);
      let steered = false;
      const { result } = await runRecordedTurn(sess, '__STEER_START__', {
        callbacks: {
          onTextDelta(delta) {
            if (delta.includes('working') && !steered) {
              steered = true;
              assert.equal(sess.steer('focus on tests'), true);
            }
          },
        },
      });
      assert.equal(steered, true);
      assert.equal(result.stopReason, 'stop');
      assert.equal(result.finalText, 'working... steered:focus on tests');
    });
  });

  test('cancels via AbortSignal (session/cancel) and settles hung cancels after cancelSettleMs', async () => {
    await withMockAgySession(
      undefined,
      { chatId: 'chat-cancel' },
      async (sess) => {
        const ac1 = new AbortController();
        const { result: r1 } = await runRecordedTurn(sess, '__WAIT_CANCEL__', {
          signal: ac1.signal,
          callbacks: { onTextDelta: (d) => d === 'started' && ac1.abort() },
        });
        assert.equal(r1.stopReason, 'aborted');
        assert.equal(r1.finalText, 'started');

        const ac2 = new AbortController();
        const t0 = Date.now();
        const { result: r2 } = await runRecordedTurn(sess, '__HANG_CANCEL__', {
          signal: ac2.signal,
          callbacks: { onTextDelta: (d) => d === 'hanging' && ac2.abort() },
        });
        const elapsed = Date.now() - t0;
        assert.equal(r2.stopReason, 'aborted');
        assert.ok(elapsed >= 120 && elapsed < 1_500, `expected bounded settle, got ${elapsed}ms`);

        const { result: r3 } = await runRecordedTurn(sess, 'hello again');
        assert.equal(r3.stopReason, 'stop');
        assert.equal(r3.finalText, 'echo:hello again');
      },
      { cancelSettleMs: 150 },
    );
  });

  test('probe() wires ModelProbeCache, promotes pre-probe session discovery, and runs real agy models subprocess safely', async () => {
    let probeCalls = 0;
    await withMockAgySession(
      undefined,
      { chatId: 'chat-pre' },
      async (_preSession, driver) => {
        assert.deepEqual(modelIds((await driver.probe()).models), [
          'gemini-4-neon',
          'claude-sonnet-5-5',
        ]);
        assert.equal(probeCalls, 0);
        assert.deepEqual(modelIds((await driver.probe({ force: true })).models), ['gemini-helium']);
        assert.equal(probeCalls, 1);
        assert.deepEqual(modelIds((await driver.probe()).models), ['gemini-helium']);
        assert.equal(probeCalls, 1);
      },
      {
        probeModels: async () => [
          makeTestModel(
            'antigravity',
            ++probeCalls === 1 ? 'gemini-helium' : 'gemini-pro-orchestrator-neon',
            { name: 'Gemini' },
          ),
        ],
      },
    );

    if (process.platform !== 'win32') {
      const fakeAgyDir = await mkdtemp(path.join(tempDir, 'fake-agy-'));
      const fakeAgyPath = path.join(fakeAgyDir, 'agy');
      await writeFile(
        fakeAgyPath,
        `#!/usr/bin/env node
const args = process.argv.slice(2);
const fakeMode = process.env.FAKE_AGY_MODE || 'ok';
if (args[0] === '--version') { process.stdout.write('1.6.1\\n'); process.exit(0); }
if (args[0] === 'login' && args[1] === '--status') { process.stdout.write('Logged in as tester@example.com\\n'); process.exit(0); }
if (args[0] === 'models') {
  if (fakeMode === 'hang') { setInterval(() => {}, 10_000); return; }
  if (fakeMode === 'error') { process.stderr.write('Failed\\n'); process.exit(1); }
  process.stdout.write('gemini-4-neon-high\\tGemini Neon (High)\\ngemini-4-neon-low\\tGemini Neon (Low)\\ngemini-helium-high\\tGemini Helium (High)\\ngemini-pro-orchestrator-neon\\tOrchestrator (Neon)\\nclaude-sonnet-5-5-high\\tClaude Sonnet 5.5 (High)\\n');
  process.exit(0);
}
process.exit(1);
`,
        'utf8',
      );
      await chmod(fakeAgyPath, 0o755);

      const cliStatus = await createAntigravityDriver({
        binaryPath: fakeAgyPath,
        env: { FAKE_AGY_MODE: 'ok' },
      }).probe();
      assert.deepEqual(
        [cliStatus.installed, cliStatus.version, cliStatus.authState, modelIds(cliStatus.models)],
        [
          true,
          '1.6.1',
          'ready',
          ['gemini-4-neon', 'gemini-helium', 'gemini-pro-orchestrator-neon', 'claude-sonnet-5-5'],
        ],
      );

      const errStatus = await createAntigravityDriver({
        binaryPath: fakeAgyPath,
        env: { FAKE_AGY_MODE: 'error' },
      }).probe();
      assert.equal(errStatus.authState, 'ready');
      assert.ok(errStatus.models.some((m) => m.id === 'gemini-4-neon'));
      assert.ok(!errStatus.models.some((m) => m.id === 'gemini-helium'));

      assert.equal(
        await probeAntigravityCliModels({
          binaryPath: path.join(tempDir, 'no-such-agy'),
          timeoutMs: 500,
        }),
        undefined,
      );

      const t0 = Date.now();
      assert.equal(
        await probeAntigravityCliModels({
          binaryPath: fakeAgyPath,
          env: { FAKE_AGY_MODE: 'hang' },
          timeoutMs: 150,
          killGraceMs: 100,
        }),
        undefined,
      );
      assert.ok(Date.now() - t0 < 2_000);

      const stdinAgyPath = path.join(fakeAgyDir, 'agy-stdin');
      await writeFile(
        stdinAgyPath,
        `#!/usr/bin/env node\nprocess.stdin.resume();\nprocess.stdin.on('end', () => { process.stdout.write('gemini-helium-high\\tGemini Helium (High)\\n'); process.exit(0); });\n`,
        'utf8',
      );
      await chmod(stdinAgyPath, 0o755);
      assert.deepEqual(
        (await probeAntigravityCliModels({ binaryPath: stdinAgyPath, timeoutMs: 1_500 }))?.map(
          (m) => m.id,
        ),
        ['gemini-helium'],
      );
    }
  });

  test('refines late tool names from _meta.toolName and title on tool_call_update', async () => {
    await withMockAgySession(undefined, { chatId: 'chat-late-tool-name' }, async (session) => {
      const { rec } = await runRecordedTurn(session, '__LATE_TOOL_NAME__', { turnId: 'turn-late' });
      assert.deepEqual(
        rec.toolStarts.map(({ id, name }) => ({ id, name })),
        [
          { id: 'tc_late_meta', name: 'other' },
          { id: 'tc_late_title', name: 'other' },
        ],
      );
      assert.deepEqual(
        rec.toolUpdates.map(({ id, name }) => ({ id, name })),
        [{ id: 'tc_late_meta', name: 'mcp__constructive__plan_app' }],
      );
      assert.deepEqual(
        rec.toolEnds.map(({ id, name }) => ({ id, name })),
        [
          { id: 'tc_late_meta', name: 'mcp__constructive__plan_app' },
          { id: 'tc_late_title', name: 'mcp__constructive__get_endpoints' },
        ],
      );
    });
  });

  (process.env.CONSTRUCTIVE_LIVE_CLI_TESTS === '1' ? test : test.skip)(
    'live agy acp handshake and session lifecycle (gated by CONSTRUCTIVE_LIVE_CLI_TESTS=1)',
    async () => {
      const driver = createAntigravityDriver();
      try {
        const status = await driver.probe();
        if (!status.installed) return;
        assert.equal(status.id, 'antigravity');
        assert.ok(status.binaryPath);
        assert.ok(status.version);
        await withDriverSession(
          driver,
          { chatId: 'live-handshake-test', cwd: process.cwd() },
          async (session) => {
            const ref = session.getExternalSessionRef();
            assert.ok(ref?.sessionId);
            assert.equal(ref?.harness, 'antigravity');
          },
          false,
        );
      } finally {
        await driver.dispose?.();
      }
    },
  );
});
