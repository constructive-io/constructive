import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';

import type {
  ChatImageInput,
  ExternalSessionRef,
  HarnessStatus,
  ModelInfo,
  PermissionMode,
  ThinkingLevel,
} from '../../contracts.js';
import { harnessDisplayName, harnessProviderId } from '../../contracts.js';
import { scrubHarnessEnv } from '../guard/hard-deny.js';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  AgentDriverSession,
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverContextUsage,
  DriverProbeOptions,
  DriverSessionOptions,
  DriverTurnInput,
  DriverTurnResult,
  DriverUsage,
  LoopbackMcpTool,
} from '../types.js';
import {
  asFiniteNumber,
  asPositiveNumber,
  asRecord,
  combineSystemPrompt,
  compareSemver,
  defined,
  errorMessage,
  fileExists,
  formatHandoffMessagesBlock,
  type GuardContext,
  type GuardEvaluator,
  type GuardPayload,
  hasEnvKeyMatch,
  isPersistentApprovalScope,
  isRecord,
  normalizeApprovalQuestions,
  resolveExecutablePath,
  SessionTracker,
  withTimeout,
} from './cli-probe-utils.js';
import { CodexRpcClient, type CodexRpcSpawnOptions } from './codex-rpc.js';
import {
  buildHarnessStatus,
  buildTurnResult,
  evaluateDriverGuard,
  invokeInProcessTool,
  makeExternalSessionRef,
  ManagedTurn,
  notInstalledStatus,
  probeCliVersion,
  STANDARD_DRIVER_CAPABILITIES,
  toContextUsage,
  unsupportedVersionStatus,
} from './driver-shared.js';
import { ModelProbeCache } from './model-probe-cache.js';

const CODEX_DISPLAY_NAME = harnessDisplayName('codex');
const CODEX_PROVIDER = harnessProviderId('codex');
const CODEX_MIN_VERSION = '0.170.0';
const DEFAULT_ABORT_GRACE_MS = 3_000;
const CODEX_MODEL_PROBE_TIMEOUT_MS = 3_000;
const CODEX_MODEL_PROBE_KILL_GRACE_MS = 500;
const CODEX_MODEL_LIST_PAGE_LIMIT = 100;
const CODEX_MODEL_LIST_MAX_PAGES = 10;
const MCP_TOKEN_ENV_VAR = 'CONSTRUCTIVE_MCP_TOKEN';
const DEFAULT_CODEX_MCP_TOOL_TIMEOUT_SEC = 30 * 60;
const CODEX_AUTH_ENV_KEYS = new Set([
  'OPENAI_API_KEY',
  'CODEX_API_KEY',
  'CODEX_ACCESS_TOKEN',
  'OPENAI_BASE_URL',
  'OPENAI_AUTH_TOKEN',
  'CODEX_HOME',
]);
const CODEX_COMPLIANCE_NOTE =
  'Uses API key, Bedrock/gateway, or Sign in with ChatGPT partner tokens. Does not initiate raw browser ChatGPT OAuth.';
const CODEX_INIT_PARAMS = {
  clientInfo: { name: 'constructive', title: 'Constructive', version: '0.1.0' },
  capabilities: { experimentalApi: true, optOutNotificationMethods: [] as string[] },
};

export const CODEX_CAPABILITIES: AgentDriverCapabilities = STANDARD_DRIVER_CAPABILITIES;
const DEFAULT_CODEX_CONTEXT_WINDOW = 400_000;
const DEFAULT_CODEX_MODELS: readonly ModelInfo[] = [
  {
    provider: CODEX_PROVIDER,
    id: 'gpt-6-luna',
    name: 'GPT-6-Luna',
    harness: 'codex',
    harnessName: CODEX_DISPLAY_NAME,
    supportsImages: true,
    contextWindow: DEFAULT_CODEX_CONTEXT_WINDOW,
  },
  {
    provider: CODEX_PROVIDER,
    id: 'gpt-5.6-luna',
    name: 'GPT-5.6-Luna',
    harness: 'codex',
    harnessName: CODEX_DISPLAY_NAME,
    supportsImages: true,
    contextWindow: DEFAULT_CODEX_CONTEXT_WINDOW,
  },
  {
    provider: CODEX_PROVIDER,
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    harness: 'codex',
    harnessName: CODEX_DISPLAY_NAME,
    supportsImages: true,
    contextWindow: DEFAULT_CODEX_CONTEXT_WINDOW,
  },
];
export type CodexGuardPayload = GuardPayload;
export type CodexGuardContext = GuardContext;
export type CodexGuardEvaluator = GuardEvaluator;

export type CodexAuthTokensProvider = (params: {
  reason: string;
  previousAccountId?: string | null;
}) => Promise<{
  accessToken: string;
  chatgptAccountId: string;
  chatgptPlanType?: string | null;
}>;

export type CodexDriverConfig = {
  binaryPath?: string;
  args?: readonly string[];
  probeBinaryVersion?: (binaryPath: string) => Promise<string | undefined>;
  probeModels?: (ctx: {
    binaryPath: string;
    env: Record<string, string | undefined>;
    authSummary?: string;
  }) => Promise<ModelInfo[] | undefined>;
  spawnClient?: (options: CodexRpcSpawnOptions) => CodexRpcClient;
  evaluateGuard?: CodexGuardEvaluator;
  chatgptAuthTokens?: CodexAuthTokensProvider;
  env?: Record<string, string | undefined>;
  requestTimeoutMs?: number;
  abortGraceMs?: number;
  onStderr?: (chunk: string) => void;
};

type CodexApprovalPolicy = 'untrusted' | 'on-request' | 'never';
type CodexSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access';
type CodexSandboxPolicy =
  | { type: 'dangerFullAccess' }
  | {
      type: 'workspaceWrite';
      writableRoots: string[];
      networkAccess: boolean;
      excludeTmpdirEnvVar: boolean;
      excludeSlashTmp: boolean;
    };
type CodexUserInput =
  | { type: 'text'; text: string; text_elements: unknown[] }
  | { type: 'image'; url: string };
type CodexDynamicToolSpec = {
  type: 'function';
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};
type CodexThreadStartResponse = { thread: { id: string } };
type CodexTurnStartResponse = { turn: { id: string } };
type CodexFileUpdateChange = { path: string; kind?: unknown; diff?: string };
type CodexTokenUsageBreakdown = {
  totalTokens?: number;
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
};
export type CodexModelRecord = {
  id?: string;
  model?: string;
  displayName?: string;
  hidden?: boolean;
  inputModalities?: string[];
  isDefault?: boolean;
  is_default?: boolean;
  contextWindow?: number;
  context_window?: number;
  modelContextWindow?: number;
  maxContextTokens?: number;
};
type CodexModelListResponse = { data?: CodexModelRecord[]; nextCursor?: string | null };

export type ProbeCodexCliModelsOptions = {
  binaryPath: string;
  args?: readonly string[];
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  killGraceMs?: number;
  chatgptAuthTokens?: CodexAuthTokensProvider;
  onStderr?: (chunk: string) => void;
  spawnClient?: (options: CodexRpcSpawnOptions) => CodexRpcClient;
};

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

function mapCodexPermissionMode(
  mode: PermissionMode | undefined,
  cwd: string,
  additionalDirs?: readonly string[],
): {
  approvalPolicy: CodexApprovalPolicy;
  sandbox: CodexSandboxMode;
  sandboxPolicy: CodexSandboxPolicy;
} {
  if (mode === 'full') {
    return {
      approvalPolicy: 'never',
      sandbox: 'danger-full-access',
      sandboxPolicy: { type: 'dangerFullAccess' },
    };
  }
  return {
    approvalPolicy: mode === 'ask' ? 'untrusted' : 'on-request',
    sandbox: 'workspace-write',
    sandboxPolicy: {
      type: 'workspaceWrite',
      writableRoots: [cwd, ...(additionalDirs ?? [])],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  };
}

function buildCodexUserInput(text: string, images?: ChatImageInput[]): CodexUserInput[] {
  const items: CodexUserInput[] = [];
  if (text.length > 0 || !images?.length) items.push({ type: 'text', text, text_elements: [] });
  for (const img of images ?? []) {
    items.push({ type: 'image', url: `data:${img.mimeType};base64,${img.data}` });
  }
  return items;
}

function sanitizeMcpServerKey(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'constructive';
}

async function refreshChatgptAuthTokens(
  provider: CodexAuthTokensProvider | undefined,
  rawParams: unknown,
): Promise<{ accessToken: string; chatgptAccountId: string; chatgptPlanType: string | null }> {
  if (!provider) throw new Error('No partner chatgptAuthTokens provider configured.');
  const params = asRecord(rawParams);
  const refreshed = await provider({
    reason: str(params.reason) ?? 'unauthorized',
    previousAccountId: str(params.previousAccountId) ?? null,
  });
  return {
    accessToken: refreshed.accessToken,
    chatgptAccountId: refreshed.chatgptAccountId,
    chatgptPlanType: refreshed.chatgptPlanType ?? null,
  };
}

type CodexTurnState = {
  ctrl: ManagedTurn;
  codexTurnId?: string;
  activeAgentMessageId?: string;
  sawDeltaForCurrentAgentMessage: boolean;
  sawThinkingDelta: boolean;
  lastUsage?: DriverUsage;
  turnError?: string;
  guardViolation?: string;
  interruptSent: boolean;
};

class CodexDriverSession implements AgentDriverSession {
  readonly id: string;
  readonly harness = 'codex' as const;
  readonly capabilities: AgentDriverCapabilities = CODEX_CAPABILITIES;

  private readonly opts: DriverSessionOptions;
  private readonly config: CodexDriverConfig;
  private readonly rpc: CodexRpcClient;
  private readonly dynamicToolsByName = new Map<string, LoopbackMcpTool>();
  private readonly toolNamesByItemId = new Map<string, string>();
  private readonly fileChangesByItemId = new Map<string, CodexFileUpdateChange[]>();

  private threadId = '';
  private modelId: string | undefined;
  private thinkingLevel: ThinkingLevel | undefined;
  private permissionMode: PermissionMode;
  private externalSessionRef: ExternalSessionRef | undefined;
  private emittedSessionRefId: string | undefined;
  private lastContextUsage: DriverContextUsage | undefined;
  private activeTurn: CodexTurnState | undefined;
  private disposed = false;

  constructor(opts: DriverSessionOptions, config: CodexDriverConfig, rpc: CodexRpcClient) {
    this.id = `codex:${opts.chatId}:${randomUUID().slice(0, 8)}`;
    this.opts = opts;
    this.config = config;
    this.rpc = rpc;
    this.modelId = opts.model?.id;
    this.thinkingLevel = opts.thinkingLevel;
    this.permissionMode = opts.permissionMode ?? 'ask';

    for (const tool of opts.inProcessTools ?? []) this.dynamicToolsByName.set(tool.name, tool);

    this.rpc.onNotification((method, params) => this.handleNotification(method, params));
    this.rpc.onRequest((method, params) => this.handleServerRequest(method, params));
    this.rpc.onExit(({ code, signal, stderrTail }) => {
      const turn = this.activeTurn;
      if (!turn) return;
      const tail = stderrTail.trim();
      turn.ctrl.settle({
        usage: turn.lastUsage,
        stopReason: turn.ctrl.aborted ? 'aborted' : 'error',
        errorMessage: turn.ctrl.aborted
          ? undefined
          : `Codex app-server exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})${tail ? `: ${tail}` : ''}`,
        externalSession: this.externalSessionRef,
      });
    });
  }

  async initialize(onModelsDiscovered?: (models: ModelInfo[]) => void): Promise<void> {
    await this.rpc.request('initialize', CODEX_INIT_PARAMS);
    this.rpc.notify('initialized');

    const perm = mapCodexPermissionMode(
      this.permissionMode,
      this.opts.cwd,
      this.opts.additionalDirs,
    );
    const dynamicTools: CodexDynamicToolSpec[] | undefined =
      !this.opts.mcpEndpoint && this.opts.inProcessTools?.length
        ? this.opts.inProcessTools.map((tool) => ({
          type: 'function',
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }))
        : undefined;

    let resumed = false;
    if (this.opts.resumeRef?.harness === 'codex' && this.opts.resumeRef.sessionId) {
      try {
        const res = await this.rpc.request<CodexThreadStartResponse>('thread/resume', {
          threadId: this.opts.resumeRef.sessionId,
          cwd: this.opts.cwd,
          approvalPolicy: perm.approvalPolicy,
          sandbox: perm.sandbox,
          ...defined({
            model: this.modelId,
            developerInstructions: this.opts.systemPromptAppend,
            runtimeWorkspaceRoots: this.opts.additionalDirs?.length
              ? [...this.opts.additionalDirs]
              : undefined,
          }),
        });
        this.threadId = res?.thread?.id || this.opts.resumeRef.sessionId;
        resumed = true;
      } catch {
        resumed = false;
      }
    }

    if (!resumed) {
      const hasStructuredHandoff = Boolean(this.opts.handoff?.messages.length);
      const startRes = await this.startFreshThread(
        perm,
        dynamicTools,
        combineSystemPrompt(
          this.opts.systemPromptAppend,
          hasStructuredHandoff ? undefined : this.opts.handoff?.summaryText,
        ),
      );
      this.threadId = startRes.thread.id;

      // Cross-harness handoff via `thread/inject_items`, falling back to `developerInstructions`.
      if (hasStructuredHandoff && this.opts.handoff) {
        const items = this.opts.handoff.messages.map((msg) => ({
          type: 'message',
          role: msg.role,
          content: [{ type: msg.role === 'user' ? 'input_text' : 'output_text', text: msg.text }],
        }));
        try {
          await this.rpc.request('thread/inject_items', { threadId: this.threadId, items });
        } catch {
          const fallbackSummary =
            this.opts.handoff.summaryText || formatHandoffMessagesBlock(this.opts.handoff.messages);
          const fallbackStart = await this.startFreshThread(
            perm,
            dynamicTools,
            combineSystemPrompt(this.opts.systemPromptAppend, fallbackSummary),
          );
          this.threadId = fallbackStart.thread.id;
        }
      }
    }

    this.externalSessionRef = makeExternalSessionRef(
      'codex',
      this.threadId,
      this.opts.hostMachineId,
    );

    if (onModelsDiscovered) {
      void fetchCodexModelsFromRpc(this.rpc)
        .then((models) => {
          if (models.length > 0) onModelsDiscovered(models);
        })
        .catch(() => {});
    }
  }

  private startFreshThread(
    perm: ReturnType<typeof mapCodexPermissionMode>,
    dynamicTools: CodexDynamicToolSpec[] | undefined,
    developerInstructions: string | undefined,
  ): Promise<CodexThreadStartResponse> {
    return this.rpc.request<CodexThreadStartResponse>('thread/start', {
      cwd: this.opts.cwd,
      approvalPolicy: perm.approvalPolicy,
      sandbox: perm.sandbox,
      ...defined({
        model: this.modelId,
        developerInstructions,
        dynamicTools,
        runtimeWorkspaceRoots: this.opts.additionalDirs?.length
          ? [...this.opts.additionalDirs]
          : undefined,
      }),
    });
  }

  getExternalSessionRef(): ExternalSessionRef | undefined {
    return this.externalSessionRef;
  }

  getContextUsage(): DriverContextUsage | undefined {
    return this.lastContextUsage;
  }

  async setModel(_provider: string, id: string): Promise<void> {
    this.modelId = id;
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    this.thinkingLevel = level;
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.permissionMode = mode;
  }

  async compact(): Promise<void> {
    if (this.disposed || !this.threadId) return;
    await this.rpc.request('thread/compact/start', { threadId: this.threadId });
  }

  async steer(text: string, images?: ChatImageInput[]): Promise<boolean> {
    if (this.disposed || !this.activeTurn?.codexTurnId || !this.threadId) return false;
    try {
      await this.rpc.request('turn/steer', {
        threadId: this.threadId,
        expectedTurnId: this.activeTurn.codexTurnId,
        input: buildCodexUserInput(text, images),
      });
      return true;
    } catch {
      return false;
    }
  }

  private sendInterruptOnce(turn: CodexTurnState): void {
    if (turn.codexTurnId && !turn.interruptSent) {
      turn.interruptSent = true;
      void this.rpc
        .request('turn/interrupt', { threadId: this.threadId, turnId: turn.codexTurnId })
        .catch(() => {});
    }
  }

  private emptyTurnResult(
    stopReason: NonNullable<DriverTurnResult['stopReason']>,
    errorMessage?: string,
  ): DriverTurnResult {
    return buildTurnResult({
      finalText: '',
      stopReason,
      errorMessage,
      externalSession: this.externalSessionRef,
    });
  }

  async runTurn(input: DriverTurnInput): Promise<DriverTurnResult> {
    if (this.disposed || input.signal.aborted) return this.emptyTurnResult('aborted');
    if (this.activeTurn) {
      return this.emptyTurnResult('error', 'A turn is already running on this Codex session.');
    }

    if (this.externalSessionRef && this.emittedSessionRefId !== this.externalSessionRef.sessionId) {
      this.emittedSessionRefId = this.externalSessionRef.sessionId;
      input.callbacks.onSessionRef?.(this.externalSessionRef);
    }

    return new Promise<DriverTurnResult>((resolve) => {
      const turn: CodexTurnState = {
        ctrl: new ManagedTurn({
          turnId: input.turnId,
          signal: input.signal,
          callbacks: input.callbacks,
          graceMs: this.config.abortGraceMs ?? DEFAULT_ABORT_GRACE_MS,
          onInterrupt: () => this.sendInterruptOnce(turn),
          onGraceTimeout: () => {
            // Close stalled transport so a delayed `turn/completed` cannot terminate the next turn.
            void this.rpc.close().catch(() => {});
            turn.ctrl.settle({
              usage: turn.lastUsage,
              stopReason: 'aborted',
              externalSession: this.externalSessionRef,
            });
          },
          onSettled: () => {
            if (this.activeTurn === turn) this.activeTurn = undefined;
          },
          resolve,
        }),
        sawDeltaForCurrentAgentMessage: false,
        sawThinkingDelta: false,
        interruptSent: false,
      };
      this.activeTurn = turn;

      const perm = mapCodexPermissionMode(
        this.permissionMode,
        this.opts.cwd,
        this.opts.additionalDirs,
      );
      const effort = this.thinkingLevel
        ? this.thinkingLevel === 'off'
          ? 'none'
          : this.thinkingLevel
        : undefined;

      void this.rpc
        .request<CodexTurnStartResponse>('turn/start', {
          threadId: this.threadId,
          input: buildCodexUserInput(input.prompt, input.images),
          ...defined({ model: this.modelId, effort }),
          approvalPolicy: perm.approvalPolicy,
          sandboxPolicy: perm.sandboxPolicy,
        })
        .then((res) => {
          if (res?.turn?.id && !turn.codexTurnId) turn.codexTurnId = res.turn.id;
          if (turn.ctrl.aborted && !turn.ctrl.settled) this.sendInterruptOnce(turn);
        })
        .catch((err) => {
          turn.ctrl.settle({
            stopReason: turn.ctrl.aborted ? 'aborted' : 'error',
            errorMessage: turn.ctrl.aborted ? undefined : errorMessage(err),
            externalSession: this.externalSessionRef,
          });
        });
    });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.activeTurn?.ctrl.settle({
      usage: this.activeTurn.lastUsage,
      stopReason: 'aborted',
      externalSession: this.externalSessionRef,
    });
    await this.rpc.close();
  }

  private async handleServerRequest(method: string, rawParams: unknown): Promise<unknown> {
    const params = asRecord(rawParams);
    switch (method) {
    case 'item/tool/call':
      return this.handleDynamicToolCall(params);
    case 'account/chatgptAuthTokens/refresh':
      return refreshChatgptAuthTokens(this.config.chatgptAuthTokens, params);
    case 'item/commandExecution/requestApproval':
    case 'execCommandApproval':
      return this.handleCommandApproval(params);
    case 'item/fileChange/requestApproval':
    case 'applyPatchApproval':
      return this.handleFileChangeApproval(params);
    case 'item/permissions/requestApproval':
      return this.handlePermissionsApproval(params);
    case 'item/tool/requestUserInput':
      return this.handleRequestUserInput(params);
    case 'mcpServer/elicitation/request':
      return this.handleMcpElicitation(params);
    default:
      return null;
    }
  }

  private async handleDynamicToolCall(params: Record<string, unknown>) {
    const toolName = str(params.tool) ?? '';
    const callId = str(params.callId) ?? randomUUID();
    const impl = this.dynamicToolsByName.get(toolName);
    if (!impl) {
      return {
        success: false,
        contentItems: [{ type: 'inputText' as const, text: `Unknown dynamic tool: ${toolName}` }],
      };
    }
    const result = await invokeInProcessTool(impl, asRecord(params.arguments), {
      chatId: this.opts.chatId,
      callId,
      signal: this.activeTurn?.ctrl.signal,
      callbacks: this.activeTurn?.ctrl.callbacks,
    });
    return {
      contentItems: result.content.map((item) =>
        item.type === 'text'
          ? { type: 'inputText' as const, text: item.text }
          : { type: 'inputImage' as const, imageUrl: `data:${item.mimeType};base64,${item.data}` },
      ),
      success: result.isError !== true,
    };
  }

  private evaluateGuard(
    toolName: string,
    toolInput: Record<string, unknown>,
    toolUseId?: string,
    cwd?: string,
  ) {
    return evaluateDriverGuard(this.config.evaluateGuard, {
      toolName,
      toolInput,
      toolUseId,
      cwd,
      workspaceCwd: this.opts.cwd,
      extraDenyPaths: this.opts.hardDenyPaths,
      chatId: this.opts.chatId,
    });
  }

  private async gateApproval<T>(opts: {
    checkGuard: () => Promise<boolean>;
    onGuardDeny: () => T;
    onInactive: (aborted: boolean) => T;
    onFullMode: () => T;
    request: DriverApprovalRequest;
    onDecision: (decision: DriverApprovalDecision) => T;
  }): Promise<T> {
    // Always run guardrails first (even in `full` mode).
    if (!(await opts.checkGuard())) return opts.onGuardDeny();
    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.ctrl.aborted) {
      return opts.onInactive(Boolean(turn?.ctrl.aborted));
    }
    if (this.permissionMode === 'full') return opts.onFullMode();
    return opts.onDecision(await turn.ctrl.callbacks.requestApproval(opts.request));
  }

  private resolveStandardApproval(opts: {
    checkGuard: () => Promise<boolean>;
    request: DriverApprovalRequest;
  }): Promise<{ decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel' }> {
    return this.gateApproval<{ decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel' }>({
      checkGuard: opts.checkGuard,
      onGuardDeny: () => ({ decision: 'decline' }),
      onInactive: (aborted) => ({ decision: aborted ? 'cancel' : 'decline' }),
      onFullMode: () => ({ decision: 'accept' }),
      request: opts.request,
      onDecision: (d) =>
        d.approved
          ? { decision: isPersistentApprovalScope(d.scope) ? 'acceptForSession' : 'accept' }
          : { decision: d.stopped ? 'cancel' : 'decline' },
    });
  }

  private handleCommandApproval(params: Record<string, unknown>) {
    const itemId = str(params.itemId) ?? randomUUID();
    const command = str(params.command) ?? '';
    const cwd = str(params.cwd) ?? this.opts.cwd;
    const reason = str(params.reason);
    const input = {
      command,
      cwd,
      ...(params.commandActions !== undefined ? { commandActions: params.commandActions } : {}),
    };
    return this.resolveStandardApproval({
      checkGuard: async () =>
        (await this.evaluateGuard('Bash', input, itemId, cwd)).decision !== 'deny',
      request: {
        requestId: str(params.approvalId) ?? itemId,
        toolCallId: itemId,
        toolName: 'commandExecution',
        title: command ? `Run command: ${command}` : 'Allow command execution?',
        ...(reason ? { description: reason } : {}),
        input,
        kind: 'command',
      },
    });
  }

  private async checkPathsAllowed(
    entries: Array<{ toolName: string; filePath: string; extra?: Record<string, unknown> }>,
    itemId: string,
  ): Promise<boolean> {
    for (const e of entries) {
      const guard = await this.evaluateGuard(
        e.toolName,
        { file_path: e.filePath, path: e.filePath, ...e.extra },
        itemId,
      );
      if (guard.decision === 'deny') return false;
    }
    return true;
  }

  private handleFileChangeApproval(params: Record<string, unknown>) {
    const itemId = str(params.itemId) ?? randomUUID();
    const grantRoot = str(params.grantRoot);
    const changes =
      this.fileChangesByItemId.get(itemId) ??
      (Array.isArray(params.changes) ? (params.changes as CodexFileUpdateChange[]) : []);

    return this.resolveStandardApproval({
      checkGuard: () =>
        this.checkPathsAllowed(
          [
            ...changes.map((c) => ({
              toolName: 'Edit',
              filePath: c.path,
              extra: { diff: c.diff ?? '', content: c.diff ?? '' },
            })),
            ...(grantRoot ? [{ toolName: 'Write', filePath: grantRoot }] : []),
          ],
          itemId,
        ),
      request: {
        requestId: itemId,
        toolCallId: itemId,
        toolName: 'fileChange',
        title: str(params.reason) ?? 'Allow file changes?',
        ...(grantRoot ? { description: `Grant write root: ${grantRoot}` } : {}),
        input: defined({ grantRoot, changes: changes.length > 0 ? changes : undefined }),
        kind: 'file_change',
      },
    });
  }

  private handlePermissionsApproval(params: Record<string, unknown>) {
    const itemId = str(params.itemId) ?? randomUUID();
    const requestedPermissions = asRecord(params.permissions);
    const denyResult = { permissions: {}, scope: 'turn' as const };
    return this.gateApproval({
      checkGuard: () => {
        const fsPerms = asRecord(requestedPermissions.fileSystem);
        const asStrings = (v: unknown) =>
          Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : [];
        return this.checkPathsAllowed(
          [
            ...asStrings(fsPerms.write).map((filePath) => ({ toolName: 'Write', filePath })),
            ...asStrings(fsPerms.read).map((filePath) => ({ toolName: 'Read', filePath })),
          ],
          itemId,
        );
      },
      onGuardDeny: () => denyResult,
      onInactive: () => denyResult,
      onFullMode: () => ({ permissions: requestedPermissions, scope: 'turn' as const }),
      request: {
        requestId: itemId,
        toolCallId: itemId,
        toolName: 'permissions',
        title: str(params.reason) ?? 'Allow additional permissions?',
        input: requestedPermissions,
        kind: 'permission',
      },
      onDecision: (d) =>
        d.approved
          ? {
            permissions: d.updatedInput ?? requestedPermissions,
            scope: isPersistentApprovalScope(d.scope) ? ('session' as const) : ('turn' as const),
          }
          : denyResult,
    });
  }

  private async handleRequestUserInput(
    params: Record<string, unknown>,
  ): Promise<{ answers: Record<string, { answers: string[] }> }> {
    const turn = this.activeTurn;
    if (!turn) return { answers: {} };
    const itemId = str(params.itemId) ?? randomUUID();
    const rawQuestions = Array.isArray(params.questions) ? params.questions : [];
    const decision = await turn.ctrl.callbacks.requestApproval({
      requestId: itemId,
      toolCallId: itemId,
      toolName: 'requestUserInput',
      title:
        (rawQuestions.length > 0 ? str(asRecord(rawQuestions[0]).header) : undefined) ??
        'Codex has a question',
      input: params,
      kind: 'question',
      questions: normalizeApprovalQuestions(rawQuestions, {
        idPrefix: 'q_',
        freeformField: 'isOther',
        includeHeader: true,
      }),
    });
    if (!decision.approved || !decision.answers) return { answers: {} };
    const answers: Record<string, { answers: string[] }> = {};
    for (const [qId, val] of Object.entries(decision.answers)) {
      answers[qId] = { answers: Array.isArray(val) ? val : [val] };
    }
    return { answers };
  }

  private async handleMcpElicitation(params: Record<string, unknown>): Promise<{
    action: 'accept' | 'decline' | 'cancel';
    content: unknown;
    _meta: null;
  }> {
    const turn = this.activeTurn;
    if (!turn) return { action: 'decline', content: null, _meta: null };
    const serverName = str(params.serverName) ?? 'mcp';
    const description = str(params.message) ?? str(params.description);
    const decision = await turn.ctrl.callbacks.requestApproval({
      requestId: str(params.elicitationId) ?? `elicitation:${randomUUID().slice(0, 8)}`,
      toolName: `mcp:${serverName}`,
      title: str(params.title) ?? `MCP server "${serverName}" requests input`,
      ...(description ? { description } : {}),
      input: params,
      kind: 'elicitation',
    });
    if (!decision.approved) {
      return { action: decision.stopped ? 'cancel' : 'decline', content: null, _meta: null };
    }
    return {
      action: 'accept',
      content: decision.updatedInput ?? decision.answers ?? {},
      _meta: null,
    };
  }

  private handleNotification(method: string, rawParams: unknown): void {
    const params = asRecord(rawParams);
    const turn = this.activeTurn;
    if (method === 'thread/tokenUsage/updated') {
      this.handleTokenUsageUpdated(params, turn);
      return;
    }
    if (!turn) return;

    switch (method) {
    case 'turn/started': {
      const id = str(asRecord(params.turn).id);
      if (id) {
        turn.codexTurnId = id;
        if (turn.ctrl.aborted) this.sendInterruptOnce(turn);
      }
      return;
    }
    case 'item/agentMessage/delta': {
      const delta = str(params.delta);
      if (!delta) return;
      const itemId = str(params.itemId);
      if (itemId && turn.activeAgentMessageId && itemId !== turn.activeAgentMessageId) {
        turn.activeAgentMessageId = itemId;
        turn.sawDeltaForCurrentAgentMessage = false;
      }
      if (!turn.sawDeltaForCurrentAgentMessage) {
        this.emitParagraphBreakIfNeeded(turn);
        turn.sawDeltaForCurrentAgentMessage = true;
        if (itemId && !turn.activeAgentMessageId) turn.activeAgentMessageId = itemId;
      }
      turn.ctrl.emitText(delta);
      return;
    }
    case 'item/reasoning/summaryTextDelta':
    case 'item/reasoning/textDelta': {
      const delta = str(params.delta);
      if (delta) {
        turn.sawThinkingDelta = true;
        turn.ctrl.emitThinking(delta);
      }
      return;
    }
    case 'item/commandExecution/outputDelta':
    case 'item/mcpToolCall/progress':
    case 'item/fileChange/outputDelta':
    case 'item/fileChange/patchUpdated': {
      const id = str(params.itemId);
      if (!id) return;
      const isCmd = method === 'item/commandExecution/outputDelta';
      const isFile = method.startsWith('item/fileChange/');
      const partialResult = isCmd
        ? str(params.delta)
        : isFile
          ? (params.delta ?? params)
          : (params.message ?? params);
      if (partialResult !== undefined) {
        turn.ctrl.callbacks.onToolUpdate?.({
          id,
          name: isFile
            ? 'fileChange'
            : (this.toolNamesByItemId.get(id) ?? (isCmd ? 'commandExecution' : 'mcpToolCall')),
          partialResult,
        });
      }
      return;
    }
    case 'turn/diff/updated': {
      const diff = str(params.diff);
      if (diff !== undefined) turn.ctrl.callbacks.onDiff?.({ unifiedDiff: diff });
      return;
    }
    case 'item/started':
      this.handleItemStarted(asRecord(params.item), turn);
      return;
    case 'item/completed':
      this.handleItemCompleted(asRecord(params.item), turn);
      return;
    case 'error': {
      const msg = str(asRecord(params.error).message);
      if (msg && params.willRetry !== true) turn.turnError = msg;
      return;
    }
    case 'turn/completed':
      this.handleTurnCompleted(params, turn);
      return;
    }
  }

  private emitParagraphBreakIfNeeded(turn: CodexTurnState): void {
    if (turn.ctrl.finalText.length > 0 && !turn.ctrl.finalText.endsWith('\n')) {
      turn.ctrl.emitText('\n\n');
    }
  }

  private resolveItemToolName(
    type: string | undefined,
    item: Record<string, unknown>,
  ): string | undefined {
    switch (type) {
    case 'commandExecution':
    case 'fileChange':
      return type;
    case 'mcpToolCall':
      return `${str(item.server) ?? 'mcp'}:${str(item.tool) ?? 'tool'}`;
    case 'dynamicToolCall':
      return str(item.tool) ?? 'tool';
    case 'collabAgentToolCall':
      return `collab:${str(item.tool) ?? 'agent'}`;
    default:
      return undefined;
    }
  }

  private handleItemStarted(item: Record<string, unknown>, turn: CodexTurnState): void {
    const type = str(item.type);
    const id = str(item.id) ?? randomUUID();
    if (type === 'agentMessage') {
      turn.activeAgentMessageId = id;
      turn.sawDeltaForCurrentAgentMessage = false;
      return;
    }
    const name = this.resolveItemToolName(type, item);
    if (!name) return;
    this.toolNamesByItemId.set(id, name);

    if (type === 'commandExecution') {
      const command = str(item.command) ?? '';
      const cwd = str(item.cwd) ?? this.opts.cwd;
      turn.ctrl.callbacks.onToolStart({
        id,
        name,
        input: {
          command,
          cwd,
          ...(item.commandActions !== undefined ? { commandActions: item.commandActions } : {}),
        },
      });
      // Fail-closed guard check in `full` mode when Codex skips approval prompts.
      if (this.permissionMode === 'full' && this.config.evaluateGuard) {
        void this.enforceFullModeGuard(turn, 'Bash', { command, cwd }, id, cwd);
      }
    } else if (type === 'fileChange') {
      const changes = Array.isArray(item.changes) ? (item.changes as CodexFileUpdateChange[]) : [];
      this.fileChangesByItemId.set(id, changes);
      turn.ctrl.callbacks.onToolStart({ id, name, input: { changes } });
      if (this.permissionMode === 'full' && this.config.evaluateGuard) {
        for (const change of changes) {
          void this.enforceFullModeGuard(
            turn,
            'Edit',
            {
              file_path: change.path,
              path: change.path,
              diff: change.diff ?? '',
              content: change.diff ?? '',
            },
            id,
            this.opts.cwd,
          );
        }
      }
    } else if (type === 'mcpToolCall' || type === 'dynamicToolCall') {
      turn.ctrl.callbacks.onToolStart({ id, name, input: item.arguments });
    } else if (type === 'collabAgentToolCall') {
      turn.ctrl.callbacks.onToolStart({
        id,
        name,
        input: {
          prompt: item.prompt,
          model: item.model,
          receiverThreadIds: item.receiverThreadIds,
        },
      });
    }
  }

  private async enforceFullModeGuard(
    turn: CodexTurnState,
    toolName: string,
    toolInput: Record<string, unknown>,
    itemId: string,
    cwd: string,
  ): Promise<void> {
    const evaluation = await this.evaluateGuard(toolName, toolInput, itemId, cwd);
    if (evaluation.decision === 'deny' && !turn.ctrl.settled && !turn.guardViolation) {
      turn.guardViolation = evaluation.reason;
      this.sendInterruptOnce(turn);
    }
  }

  private handleItemCompleted(item: Record<string, unknown>, turn: CodexTurnState): void {
    const type = str(item.type);
    const id = str(item.id) ?? '';
    if (id) this.toolNamesByItemId.delete(id);
    const status = str(item.status);

    switch (type) {
    case 'agentMessage': {
      const text = str(item.text);
      if (text && !turn.sawDeltaForCurrentAgentMessage) {
        this.emitParagraphBreakIfNeeded(turn);
        turn.ctrl.emitText(text);
      }
      turn.activeAgentMessageId = undefined;
      turn.sawDeltaForCurrentAgentMessage = false;
      return;
    }
    case 'reasoning': {
      if (!turn.sawThinkingDelta) {
        const parts = [
          ...(Array.isArray(item.summary) ? item.summary : []),
          ...(Array.isArray(item.content) ? item.content : []),
        ].filter((s): s is string => typeof s === 'string');
        if (parts.length > 0) turn.ctrl.emitThinking(parts.join('\n'));
      }
      return;
    }
    case 'commandExecution': {
      const exitCode = asFiniteNumber(item.exitCode);
      turn.ctrl.callbacks.onToolEnd({
        id,
        name: 'commandExecution',
        output: str(item.aggregatedOutput) ?? '',
        details: {
          exitCode: exitCode ?? null,
          durationMs: asFiniteNumber(item.durationMs) ?? null,
          status: status ?? null,
        },
        isError:
            status === 'failed' ||
            status === 'declined' ||
            (exitCode !== undefined && exitCode !== 0),
      });
      return;
    }
    case 'fileChange': {
      const changes = Array.isArray(item.changes)
        ? (item.changes as CodexFileUpdateChange[])
        : [];
      const diff = changes
        .map((c) => (typeof c.diff === 'string' ? c.diff : ''))
        .filter(Boolean)
        .join('\n');
      turn.ctrl.callbacks.onToolEnd({
        id,
        name: 'fileChange',
        output: changes,
        details: { status: status ?? null },
        isError: status === 'failed' || status === 'declined',
        ...(diff ? { diff } : {}),
      });
      this.fileChangesByItemId.delete(id);
      return;
    }
    case 'mcpToolCall': {
      const server = str(item.server) ?? 'mcp';
      const tool = str(item.tool) ?? 'tool';
      const resultObj = isRecord(item.result) ? item.result : undefined;
      const isError = status === 'failed' || item.error != null || resultObj?.isError === true;
      turn.ctrl.callbacks.onToolEnd({
        id,
        name: `${server}:${tool}`,
        output: item.error != null ? item.error : item.result,
        details:
            !isError && resultObj?.structuredContent !== undefined
              ? resultObj.structuredContent
              : {
                server,
                tool,
                durationMs: asFiniteNumber(item.durationMs) ?? null,
                status: status ?? null,
              },
        isError,
      });
      return;
    }
    case 'dynamicToolCall':
      turn.ctrl.callbacks.onToolEnd({
        id,
        name: str(item.tool) ?? 'tool',
        output: item.contentItems ?? null,
        details: {
          durationMs: asFiniteNumber(item.durationMs) ?? null,
          status: status ?? null,
          success: typeof item.success === 'boolean' ? item.success : null,
        },
        isError: item.success === false || status === 'failed',
      });
      return;
    case 'collabAgentToolCall':
      turn.ctrl.callbacks.onToolEnd({
        id,
        name: `collab:${str(item.tool) ?? 'agent'}`,
        output: item.agentsStates ?? null,
        details: { status: status ?? null, receiverThreadIds: item.receiverThreadIds ?? [] },
        isError: status === 'failed',
      });
      return;
    }
  }

  private handleTokenUsageUpdated(
    params: Record<string, unknown>,
    turn: CodexTurnState | undefined,
  ): void {
    const tokenUsage = asRecord(params.tokenUsage);
    const total = asRecord(tokenUsage.total) as CodexTokenUsageBreakdown;
    const last = asRecord(tokenUsage.last) as CodexTokenUsageBreakdown;
    const breakdown =
      last.inputTokens !== undefined || last.outputTokens !== undefined ? last : total;

    const usage: DriverUsage = {
      inputTokens: breakdown.inputTokens ?? 0,
      outputTokens: breakdown.outputTokens ?? 0,
      ...defined({
        cacheReadTokens:
          typeof breakdown.cachedInputTokens === 'number' ? breakdown.cachedInputTokens : undefined,
        cacheWriteTokens:
          typeof breakdown.cacheWriteInputTokens === 'number'
            ? breakdown.cacheWriteInputTokens
            : undefined,
        thinkingTokens:
          typeof breakdown.reasoningOutputTokens === 'number'
            ? breakdown.reasoningOutputTokens
            : undefined,
      }),
      totalTokens:
        breakdown.totalTokens ?? (breakdown.inputTokens ?? 0) + (breakdown.outputTokens ?? 0),
    };
    if (turn) {
      turn.lastUsage = usage;
      turn.ctrl.callbacks.onUsage?.(usage);
    }

    const modelContextWindow = asFiniteNumber(tokenUsage.modelContextWindow);
    if (modelContextWindow !== undefined && modelContextWindow > 0) {
      const contextUsage = toContextUsage(
        total.totalTokens ?? breakdown.totalTokens ?? 0,
        modelContextWindow,
      );
      this.lastContextUsage = contextUsage;
      turn?.ctrl.callbacks.onContextUsage?.(contextUsage);
    }
  }

  private handleTurnCompleted(params: Record<string, unknown>, turn: CodexTurnState): void {
    const threadId = str(params.threadId);
    if (threadId && this.threadId && threadId !== this.threadId) return;
    const turnObj = asRecord(params.turn);
    const completedTurnId = str(turnObj.id);
    if (completedTurnId && turn.codexTurnId && completedTurnId !== turn.codexTurnId) return;

    const status = str(turnObj.status);
    let stopReason: NonNullable<DriverTurnResult['stopReason']> = 'stop';
    let errMsg: string | undefined;
    if (turn.guardViolation) {
      stopReason = 'error';
      errMsg = turn.guardViolation;
    } else if (status === 'interrupted' || turn.ctrl.aborted) {
      stopReason = 'aborted';
    } else if (status === 'failed') {
      stopReason = 'error';
      errMsg = str(asRecord(turnObj.error).message) ?? turn.turnError ?? 'Codex turn failed.';
    }
    turn.ctrl.settle({
      usage: turn.lastUsage,
      stopReason,
      errorMessage: errMsg,
      externalSession: this.externalSessionRef,
    });
  }
}

export function mapCodexModelList(records: readonly CodexModelRecord[] | undefined): ModelInfo[] {
  if (!Array.isArray(records)) return [];
  const defaults: ModelInfo[] = [];
  const rest: ModelInfo[] = [];
  const seen = new Set<string>();
  for (const m of records) {
    if (!m || m.hidden) continue;
    const id = (m.model || m.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const modalities = Array.isArray(m.inputModalities) ? m.inputModalities : [];
    const info: ModelInfo = {
      provider: CODEX_PROVIDER,
      id,
      name: (typeof m.displayName === 'string' ? m.displayName.trim() : '') || id,
      harness: 'codex',
      harnessName: CODEX_DISPLAY_NAME,
      supportsImages: modalities.length === 0 || modalities.includes('image'),
      contextWindow:
        asPositiveNumber(m.contextWindow) ??
        asPositiveNumber(m.context_window) ??
        asPositiveNumber(m.modelContextWindow) ??
        asPositiveNumber(m.maxContextTokens) ??
        DEFAULT_CODEX_CONTEXT_WINDOW,
    };
    (m.isDefault === true || m.is_default === true ? defaults : rest).push(info);
  }
  return [...defaults, ...rest];
}

async function fetchCodexModelsFromRpc(
  rpc: CodexRpcClient,
  opts?: { deadlineMs?: number; maxPages?: number },
): Promise<ModelInfo[]> {
  const maxPages = opts?.maxPages ?? CODEX_MODEL_LIST_MAX_PAGES;
  const allRecords: CodexModelRecord[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    let requestTimeoutMs: number | undefined;
    if (opts?.deadlineMs !== undefined) {
      const remaining = opts.deadlineMs - Date.now();
      if (remaining <= 0) throw new Error('Codex model/list probe timed out.');
      requestTimeoutMs = remaining;
    }
    const res = await rpc.request<CodexModelListResponse>(
      'model/list',
      { includeHidden: false, limit: CODEX_MODEL_LIST_PAGE_LIMIT, ...(cursor ? { cursor } : {}) },
      requestTimeoutMs,
    );
    if (Array.isArray(res?.data)) allRecords.push(...res.data);
    const nextCursor =
      typeof res?.nextCursor === 'string' && res.nextCursor.length > 0 ? res.nextCursor : undefined;
    if (!nextCursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return mapCodexModelList(allRecords);
}

export async function probeCodexCliModels(
  options: ProbeCodexCliModelsOptions,
): Promise<ModelInfo[] | undefined> {
  if (!options.binaryPath) return undefined;
  const timeoutMs = options.timeoutMs ?? CODEX_MODEL_PROBE_TIMEOUT_MS;
  const deadlineMs = Date.now() + timeoutMs;

  let rpc: CodexRpcClient;
  try {
    rpc = (options.spawnClient ?? CodexRpcClient.spawn)({
      command: options.binaryPath,
      args: options.args ? [...options.args] : ['app-server', '--listen', 'stdio://'],
      cwd: options.cwd,
      env: scrubHarnessEnv(process.env, options.env),
      defaultTimeoutMs: timeoutMs,
      killGraceMs: options.killGraceMs ?? CODEX_MODEL_PROBE_KILL_GRACE_MS,
      onStderr: options.onStderr,
    });
  } catch {
    return undefined;
  }

  if (options.chatgptAuthTokens) {
    const tokenProvider = options.chatgptAuthTokens;
    rpc.onRequest(async (method, rawParams) =>
      method === 'account/chatgptAuthTokens/refresh'
        ? refreshChatgptAuthTokens(tokenProvider, rawParams)
        : null,
    );
  }

  try {
    const runProbe = async (): Promise<ModelInfo[] | undefined> => {
      await rpc.request('initialize', CODEX_INIT_PARAMS, Math.max(1, deadlineMs - Date.now()));
      rpc.notify('initialized');
      const models = await fetchCodexModelsFromRpc(rpc, { deadlineMs });
      return models.length > 0 ? models : undefined;
    };
    return await withTimeout(
      runProbe().catch((): undefined => undefined),
      timeoutMs,
      undefined,
    );
  } finally {
    await rpc.close().catch(() => {});
  }
}

export function createCodexDriver(config: CodexDriverConfig = {}): AgentDriver {
  const modelCache = new ModelProbeCache({ initialModels: DEFAULT_CODEX_MODELS });
  const sessions = new SessionTracker<CodexDriverSession>();
  const mergedBaseEnv = (): Record<string, string | undefined> => ({
    ...process.env,
    ...config.env,
  });
  const resolveBinary = (env: Record<string, string | undefined>) =>
    resolveExecutablePath(config.binaryPath ?? 'codex', env);

  const detectAuthReadiness = async (
    env: Record<string, string | undefined>,
  ): Promise<{ authState: HarnessStatus['authState']; authSummary?: string }> => {
    if (config.chatgptAuthTokens) {
      return { authState: 'ready', authSummary: 'Sign in with ChatGPT partner tokens' };
    }
    if (env.OPENAI_API_KEY || env.CODEX_API_KEY) {
      return { authState: 'ready', authSummary: 'OpenAI API key' };
    }
    if (env.CODEX_ACCESS_TOKEN)
      return { authState: 'ready', authSummary: 'Enterprise Codex token' };
    if (env.OPENAI_BASE_URL && env.OPENAI_AUTH_TOKEN) {
      return { authState: 'ready', authSummary: 'Gateway provider' };
    }
    const codexHome = env.CODEX_HOME || join(homedir(), '.codex');
    if (await fileExists(join(codexHome, 'auth.json'))) {
      return { authState: 'ready', authSummary: 'Pre-authenticated local credentials' };
    }
    return { authState: 'unauthenticated' };
  };

  return {
    id: 'codex',
    name: CODEX_DISPLAY_NAME,
    capabilities: CODEX_CAPABILITIES,

    async probe(opts?: DriverProbeOptions): Promise<HarnessStatus> {
      const env = mergedBaseEnv();
      const binaryPath = await resolveBinary(env);
      if (!binaryPath)
        return notInstalledStatus('codex', CODEX_DISPLAY_NAME, CODEX_COMPLIANCE_NOTE);

      const version = config.probeBinaryVersion
        ? await config.probeBinaryVersion(binaryPath)
        : await probeCliVersion(binaryPath);
      if (version && compareSemver(version, CODEX_MIN_VERSION) < 0) {
        return unsupportedVersionStatus(
          'codex',
          CODEX_DISPLAY_NAME,
          binaryPath,
          version,
          CODEX_MIN_VERSION,
          CODEX_COMPLIANCE_NOTE,
        );
      }

      const { authState, authSummary } = await detectAuthReadiness(env);
      if (authState === 'ready') {
        await modelCache.resolve({
          binaryPath,
          authSummary,
          force: opts?.force === true,
          skipFetch: config.spawnClient !== undefined && config.probeModels === undefined,
          fetcher: () =>
            config.probeModels
              ? config.probeModels({ binaryPath, env, authSummary })
              : probeCodexCliModels({
                binaryPath,
                args: config.args,
                env: config.env,
                chatgptAuthTokens: config.chatgptAuthTokens,
                onStderr: config.onStderr,
              }),
        });
      }

      return buildHarnessStatus({
        id: 'codex',
        name: CODEX_DISPLAY_NAME,
        installed: true,
        binaryPath,
        version,
        authState,
        authSummary,
        complianceNote: CODEX_COMPLIANCE_NOTE,
        models: authState === 'ready' ? (modelCache.getModels() ?? []) : [],
      });
    },

    async listModels(): Promise<ModelInfo[]> {
      return modelCache.getModels() ?? [...DEFAULT_CODEX_MODELS];
    },

    async createSession(opts: DriverSessionOptions): Promise<AgentDriverSession> {
      const spawnArgs: string[] = config.args
        ? [...config.args]
        : ['app-server', '--listen', 'stdio://'];
      const baseEnv = mergedBaseEnv();
      const resolvedBinaryPath = (await resolveBinary(baseEnv)) ?? modelCache.getLastBinaryPath();
      const hasSessionAuthOverride = hasEnvKeyMatch(opts.env, CODEX_AUTH_ENV_KEYS);

      let sessionCacheAuthSummary = resolvedBinaryPath
        ? modelCache.getLastAuthSummary(resolvedBinaryPath)
        : undefined;
      if (resolvedBinaryPath && sessionCacheAuthSummary === undefined && !hasSessionAuthOverride) {
        sessionCacheAuthSummary = (await detectAuthReadiness(baseEnv)).authSummary ?? '';
        modelCache.setLastAuthSummary(resolvedBinaryPath, sessionCacheAuthSummary);
      }

      const envOverrides: Record<string, string | undefined> = { ...config.env, ...opts.env };
      if (opts.mcpEndpoint) {
        const key = sanitizeMcpServerKey(opts.mcpEndpoint.name);
        spawnArgs.push(
          '-c',
          `mcp_servers.${key}.url=${JSON.stringify(opts.mcpEndpoint.url)}`,
          '-c',
          `mcp_servers.${key}.bearer_token_env_var=${JSON.stringify(MCP_TOKEN_ENV_VAR)}`,
          '-c',
          `mcp_servers.${key}.tool_timeout_sec=${DEFAULT_CODEX_MCP_TOOL_TIMEOUT_SEC}`,
        );
        envOverrides[MCP_TOKEN_ENV_VAR] = opts.mcpEndpoint.token;
      }

      const rpc = (config.spawnClient ?? CodexRpcClient.spawn)({
        command: config.binaryPath ?? 'codex',
        args: spawnArgs,
        cwd: opts.cwd,
        env: scrubHarnessEnv(process.env, envOverrides),
        defaultTimeoutMs: config.requestTimeoutMs,
        onStderr: config.onStderr,
      });

      const session = new CodexDriverSession(opts, config, rpc);
      try {
        await session.initialize((discovered) => {
          const binPath = resolvedBinaryPath ?? modelCache.getLastBinaryPath();
          modelCache.recordSessionDiscovery(discovered, {
            binaryPath: binPath,
            authSummary: binPath
              ? (modelCache.getLastAuthSummary(binPath) ?? sessionCacheAuthSummary ?? '')
              : undefined,
            allowCacheSync: Boolean(binPath) && !hasSessionAuthOverride,
          });
        });
      } catch (err) {
        await rpc.close();
        throw err;
      }
      return sessions.track(session);
    },

    async dispose(): Promise<void> {
      await sessions.disposeAll();
    },
  };
}
