import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, constants as fsConstants } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

import type {
  ChatImageInput,
  ExternalSessionRef,
  HarnessStatus,
  ModelInfo,
  PermissionMode,
  ThinkingLevel,
} from '../../contracts.js';
import { harnessDisplayName, harnessProviderId } from '../../contracts.js';
import { DEFAULT_CODEX_CONTEXT_WINDOW, DEFAULT_CODEX_MODELS } from '../fallback-models.js';
import { scrubHarnessEnv } from '../guard/hard-deny.js';
import type {
  AgentDriver,
  AgentDriverCapabilities,
  AgentDriverSession,
  DriverContextUsage,
  DriverProbeOptions,
  DriverSessionOptions,
  DriverTurnCallbacks,
  DriverTurnInput,
  DriverTurnResult,
  DriverUsage,
  GuardEvaluation,
  LoopbackMcpTool,
} from '../types.js';
import { CodexRpcClient, type CodexRpcSpawnOptions } from './codex-rpc.js';

const execFileAsync = promisify(execFile);

const CODEX_DISPLAY_NAME = harnessDisplayName('codex');
const CODEX_PROVIDER = harnessProviderId('codex');
const CODEX_MIN_VERSION = '0.170.0';
const DEFAULT_ABORT_GRACE_MS = 3_000;
const MODEL_PROBE_CACHE_TTL_MS = 5 * 60 * 1_000;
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

export const CODEX_CAPABILITIES: AgentDriverCapabilities = {
  steer: true,
  images: true,
  compact: true,
  nativeTools: true,
  mcpBridge: true,
  customApprovalCards: true,
  resumableFromRunLog: true,
  supportsPermissionModes: true,
};

export type CodexGuardPayload = {
  tool_name: string;
  tool_input: unknown;
  tool_use_id?: string;
  cwd?: string;
};

export type CodexGuardContext = {
  workspaceCwd: string;
  extraDenyPaths?: readonly string[];
  chatId?: string;
};

export type CodexGuardEvaluator = (
  payload: CodexGuardPayload,
  ctx: CodexGuardContext,
) => GuardEvaluation | Promise<GuardEvaluation>;

export type CodexAuthTokensProvider = (params: {
  reason: string;
  previousAccountId?: string | null;
}) => Promise<{
  accessToken: string;
  chatgptAccountId: string;
  chatgptPlanType?: string | null;
}>;

export type CodexDriverConfig = {
  /** Path or command name for `codex` binary (defaults to `'codex'`). */
  binaryPath?: string;
  /** Override args passed when spawning (defaults to `['app-server', '--listen', 'stdio://']`; injectable for mock tests). */
  args?: readonly string[];
  /** Optional version probe override for `probe()` (useful in tests). */
  probeBinaryVersion?: (binaryPath: string) => Promise<string | undefined>;
  /** Optional custom out-of-band model catalog probe override (useful in tests). */
  probeModels?: (ctx: {
    binaryPath: string;
    env: Record<string, string | undefined>;
    authSummary?: string;
  }) => Promise<ModelInfo[] | undefined>;
  /** Optional custom RPC client factory override (useful in tests). */
  spawnClient?: (options: CodexRpcSpawnOptions) => CodexRpcClient;
  /** Optional guardrail evaluator invoked on command/file approvals and executions (enforced even in `full` mode). */
  evaluateGuard?: CodexGuardEvaluator;
  /** Optional partner "Sign in with ChatGPT" token refresh callback (`account/chatgptAuthTokens/refresh`). */
  chatgptAuthTokens?: CodexAuthTokensProvider;
  /** Base environment variables merged with `process.env` and per-session `opts.env`. */
  env?: Record<string, string | undefined>;
  /** Per-RPC timeout in milliseconds (default 60_000). */
  requestTimeoutMs?: number;
  /** Milliseconds to wait after `turn/interrupt` on abort before settling the turn (default 3_000). */
  abortGraceMs?: number;
  /** Optional stderr callback for diagnostics. */
  onStderr?: (chunk: string) => void;
};

// ---------------------------------------------------------------------------
// Wire shapes matching `codex app-server generate-ts` (v0.177.x)
// ---------------------------------------------------------------------------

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

type CodexThreadStartResponse = {
  thread: { id: string };
};

type CodexTurnStartResponse = {
  turn: { id: string };
};

type CodexFileUpdateChange = {
  path: string;
  kind?: unknown;
  diff?: string;
};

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

type CodexModelListResponse = {
  data?: CodexModelRecord[];
  nextCursor?: string | null;
};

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function isExecutable(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function findExecutableOnPath(
  name: string,
  pathEnv: string | undefined,
): Promise<string | undefined> {
  if (isAbsolute(name)) {
    return (await isExecutable(name)) ? name : undefined;
  }
  const dirs = (pathEnv ?? '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, name);
    if (await isExecutable(candidate)) return candidate;
  }
  return undefined;
}

function parseSemver(raw: string): string | undefined {
  const match = raw.match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/);
  return match?.[1];
}

function compareSemver(a: string, b: string): number {
  const pa = a
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = b
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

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
  // 'ask' maps to 'untrusted' so Codex prompts before non-read-only commands and edits;
  // 'workspace' maps to 'on-request' so routine workspace actions run inside the sandbox.
  const writableRoots = [cwd, ...(additionalDirs ?? [])];
  return {
    approvalPolicy: mode === 'ask' ? 'untrusted' : 'on-request',
    sandbox: 'workspace-write',
    sandboxPolicy: {
      type: 'workspaceWrite',
      writableRoots,
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  };
}

function mapCodexEffort(level?: ThinkingLevel): string | undefined {
  if (!level) return undefined;
  switch (level) {
  case 'off':
    return 'none';
  case 'minimal':
    return 'minimal';
  case 'low':
    return 'low';
  case 'medium':
    return 'medium';
  case 'high':
    return 'high';
  case 'xhigh':
    return 'xhigh';
  case 'max':
    return 'max';
  }
}

function buildCodexUserInput(text: string, images?: ChatImageInput[]): CodexUserInput[] {
  const items: CodexUserInput[] = [];
  if (text.length > 0 || !images || images.length === 0) {
    items.push({ type: 'text', text, text_elements: [] });
  }
  if (images) {
    for (const img of images) {
      items.push({
        type: 'image',
        url: `data:${img.mimeType};base64,${img.data}`,
      });
    }
  }
  return items;
}

function sanitizeMcpServerKey(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'constructive';
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

// ---------------------------------------------------------------------------
// Active turn state
// ---------------------------------------------------------------------------

type ActiveCodexTurn = {
  turnId: string;
  codexTurnId?: string;
  signal: AbortSignal;
  callbacks: DriverTurnCallbacks;
  finalText: string;
  finalThinking: string;
  sawTextDelta: boolean;
  activeAgentMessageId?: string;
  sawDeltaForCurrentAgentMessage: boolean;
  sawThinkingDelta: boolean;
  lastUsage?: DriverUsage;
  turnError?: string;
  guardViolation?: string;
  aborted: boolean;
  settled: boolean;
  interruptSent: boolean;
  abortTimer?: ReturnType<typeof setTimeout>;
  onAbort: () => void;
  resolve: (result: DriverTurnResult) => void;
};

// ---------------------------------------------------------------------------
// CodexDriverSession
// ---------------------------------------------------------------------------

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
  private activeTurn: ActiveCodexTurn | undefined;
  private disposed = false;

  constructor(opts: DriverSessionOptions, config: CodexDriverConfig, rpc: CodexRpcClient) {
    this.id = `codex:${opts.chatId}:${randomUUID().slice(0, 8)}`;
    this.opts = opts;
    this.config = config;
    this.rpc = rpc;
    this.modelId = opts.model?.id;
    this.thinkingLevel = opts.thinkingLevel;
    this.permissionMode = opts.permissionMode ?? 'ask';

    if (opts.inProcessTools) {
      for (const tool of opts.inProcessTools) {
        this.dynamicToolsByName.set(tool.name, tool);
      }
    }

    this.rpc.onNotification((method, params) => {
      this.handleNotification(method, params);
    });
    this.rpc.onRequest((method, params, id) => this.handleServerRequest(method, params, id));
    this.rpc.onExit(({ code, signal, stderrTail }) => {
      if (this.activeTurn) {
        const tail = stderrTail.trim();
        this.settleTurn(this.activeTurn, {
          finalText: this.activeTurn.finalText,
          ...(this.activeTurn.finalThinking
            ? { finalThinking: this.activeTurn.finalThinking }
            : {}),
          ...(this.activeTurn.lastUsage ? { usage: this.activeTurn.lastUsage } : {}),
          stopReason: this.activeTurn.aborted ? 'aborted' : 'error',
          errorMessage: this.activeTurn.aborted
            ? undefined
            : `Codex app-server exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'null'})${tail ? `: ${tail}` : ''}`,
          externalSession: this.externalSessionRef,
        });
      }
    });
  }

  async initialize(onModelsDiscovered?: (models: ModelInfo[]) => void): Promise<void> {
    await this.rpc.request('initialize', {
      clientInfo: { name: 'constructive', title: 'Constructive', version: '0.1.0' },
      capabilities: { experimentalApi: true, optOutNotificationMethods: [] },
    });
    this.rpc.notify('initialized');

    const perm = mapCodexPermissionMode(
      this.permissionMode,
      this.opts.cwd,
      this.opts.additionalDirs,
    );
    const dynamicTools: CodexDynamicToolSpec[] | undefined =
      !this.opts.mcpEndpoint && this.opts.inProcessTools && this.opts.inProcessTools.length > 0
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
          ...(this.modelId ? { model: this.modelId } : {}),
          ...(this.opts.systemPromptAppend
            ? { developerInstructions: this.opts.systemPromptAppend }
            : {}),
          approvalPolicy: perm.approvalPolicy,
          sandbox: perm.sandbox,
          ...(this.opts.additionalDirs?.length
            ? { runtimeWorkspaceRoots: [...this.opts.additionalDirs] }
            : {}),
        });
        this.threadId = res?.thread?.id || this.opts.resumeRef.sessionId;
        resumed = true;
      } catch {
        // Fall back cleanly to starting a fresh thread below.
        resumed = false;
      }
    }

    if (!resumed) {
      const hasStructuredHandoff = Boolean(
        this.opts.handoff && this.opts.handoff.messages.length > 0,
      );
      const initialDevInstructions = this.buildDeveloperInstructions(
        hasStructuredHandoff ? undefined : this.opts.handoff?.summaryText,
      );

      const startRes = await this.startFreshThread(perm, dynamicTools, initialDevInstructions);
      this.threadId = startRes.thread.id;

      // Cross-harness handoff hydration via `thread/inject_items`, falling back to
      // `developerInstructions` if the server rejects `thread/inject_items`.
      if (hasStructuredHandoff && this.opts.handoff) {
        const items = this.opts.handoff.messages.map((msg) => ({
          type: 'message',
          role: msg.role,
          content: [
            {
              type: msg.role === 'user' ? 'input_text' : 'output_text',
              text: msg.text,
            },
          ],
        }));

        try {
          await this.rpc.request('thread/inject_items', {
            threadId: this.threadId,
            items,
          });
        } catch {
          const fallbackSummary =
            this.opts.handoff.summaryText ||
            this.opts.handoff.messages
              .map((m) => `[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.text}`)
              .join('\n\n');
          const fallbackInstructions = this.buildDeveloperInstructions(fallbackSummary);
          const fallbackStart = await this.startFreshThread(
            perm,
            dynamicTools,
            fallbackInstructions,
          );
          this.threadId = fallbackStart.thread.id;
        }
      }
    }

    this.externalSessionRef = {
      harness: 'codex',
      sessionId: this.threadId,
      ...(this.opts.hostMachineId ? { hostMachineId: this.opts.hostMachineId } : {}),
      updatedAt: Date.now(),
    };

    if (onModelsDiscovered) {
      void fetchCodexModelsFromRpc(this.rpc)
        .then((models) => {
          if (models.length > 0) {
            onModelsDiscovered(models);
          }
        })
        .catch(() => {});
    }
  }

  private async startFreshThread(
    perm: ReturnType<typeof mapCodexPermissionMode>,
    dynamicTools: CodexDynamicToolSpec[] | undefined,
    developerInstructions: string | undefined,
  ): Promise<CodexThreadStartResponse> {
    return this.rpc.request<CodexThreadStartResponse>('thread/start', {
      ...(this.modelId ? { model: this.modelId } : {}),
      cwd: this.opts.cwd,
      approvalPolicy: perm.approvalPolicy,
      sandbox: perm.sandbox,
      ...(developerInstructions ? { developerInstructions } : {}),
      ...(dynamicTools ? { dynamicTools } : {}),
      ...(this.opts.additionalDirs?.length
        ? { runtimeWorkspaceRoots: [...this.opts.additionalDirs] }
        : {}),
    });
  }

  private buildDeveloperInstructions(handoffSummary?: string): string | undefined {
    const parts: string[] = [];
    if (this.opts.systemPromptAppend) parts.push(this.opts.systemPromptAppend);
    if (handoffSummary) parts.push(handoffSummary);
    return parts.length > 0 ? parts.join('\n\n') : undefined;
  }

  getExternalSessionRef(): ExternalSessionRef | undefined {
    return this.externalSessionRef;
  }

  getContextUsage(): DriverContextUsage | undefined {
    return this.lastContextUsage;
  }

  isClosed(): boolean {
    return this.rpc.isClosed;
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
    if (this.disposed || !this.activeTurn || !this.activeTurn.codexTurnId || !this.threadId) {
      return false;
    }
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

  async runTurn(input: DriverTurnInput): Promise<DriverTurnResult> {
    if (this.disposed || input.signal.aborted) {
      return {
        finalText: '',
        stopReason: 'aborted',
        externalSession: this.externalSessionRef,
      };
    }

    if (this.activeTurn) {
      return {
        finalText: '',
        stopReason: 'error',
        errorMessage: 'A turn is already running on this Codex session.',
        externalSession: this.externalSessionRef,
      };
    }

    if (this.externalSessionRef && this.emittedSessionRefId !== this.externalSessionRef.sessionId) {
      this.emittedSessionRefId = this.externalSessionRef.sessionId;
      input.callbacks.onSessionRef?.(this.externalSessionRef);
    }

    return new Promise<DriverTurnResult>((resolve) => {
      const turn: ActiveCodexTurn = {
        turnId: input.turnId,
        signal: input.signal,
        callbacks: input.callbacks,
        finalText: '',
        finalThinking: '',
        sawTextDelta: false,
        sawDeltaForCurrentAgentMessage: false,
        sawThinkingDelta: false,
        aborted: false,
        settled: false,
        interruptSent: false,
        onAbort: () => {
          this.handleTurnAbort(turn);
        },
        resolve,
      };

      this.activeTurn = turn;
      input.signal.addEventListener('abort', turn.onAbort, { once: true });

      const perm = mapCodexPermissionMode(
        this.permissionMode,
        this.opts.cwd,
        this.opts.additionalDirs,
      );
      const effort = mapCodexEffort(this.thinkingLevel);

      void this.rpc
        .request<CodexTurnStartResponse>('turn/start', {
          threadId: this.threadId,
          input: buildCodexUserInput(input.prompt, input.images),
          ...(this.modelId ? { model: this.modelId } : {}),
          ...(effort ? { effort } : {}),
          approvalPolicy: perm.approvalPolicy,
          sandboxPolicy: perm.sandboxPolicy,
        })
        .then((res) => {
          if (res?.turn?.id && !turn.codexTurnId) {
            turn.codexTurnId = res.turn.id;
          }
          // If abort fired while `turn/start` was in flight, send `turn/interrupt` now.
          if (turn.aborted && !turn.settled && turn.codexTurnId && !turn.interruptSent) {
            turn.interruptSent = true;
            void this.rpc
              .request('turn/interrupt', {
                threadId: this.threadId,
                turnId: turn.codexTurnId,
              })
              .catch(() => {});
          }
        })
        .catch((err) => {
          if (!turn.settled) {
            this.settleTurn(turn, {
              finalText: turn.finalText,
              ...(turn.finalThinking ? { finalThinking: turn.finalThinking } : {}),
              stopReason: turn.aborted ? 'aborted' : 'error',
              errorMessage: turn.aborted
                ? undefined
                : err instanceof Error
                  ? err.message
                  : String(err),
              externalSession: this.externalSessionRef,
            });
          }
        });
    });
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    if (this.activeTurn) {
      this.settleTurn(this.activeTurn, {
        finalText: this.activeTurn.finalText,
        ...(this.activeTurn.finalThinking ? { finalThinking: this.activeTurn.finalThinking } : {}),
        ...(this.activeTurn.lastUsage ? { usage: this.activeTurn.lastUsage } : {}),
        stopReason: 'aborted',
        externalSession: this.externalSessionRef,
      });
    }

    await this.rpc.close();
  }

  // -------------------------------------------------------------------------
  // Server-initiated requests (approvals, user input, elicitations, dynamicTools)
  // -------------------------------------------------------------------------

  private async handleServerRequest(
    method: string,
    rawParams: unknown,
    _id: string | number,
  ): Promise<unknown> {
    const params = asRecord(rawParams);

    if (method === 'item/tool/call') {
      return this.handleDynamicToolCall(params);
    }

    if (method === 'account/chatgptAuthTokens/refresh') {
      return this.handleChatgptAuthRefresh(params);
    }

    if (method === 'item/commandExecution/requestApproval' || method === 'execCommandApproval') {
      return this.handleCommandApproval(params);
    }

    if (method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval') {
      return this.handleFileChangeApproval(params);
    }

    if (method === 'item/permissions/requestApproval') {
      return this.handlePermissionsApproval(params);
    }

    if (method === 'item/tool/requestUserInput') {
      return this.handleRequestUserInput(params);
    }

    if (method === 'mcpServer/elicitation/request') {
      return this.handleMcpElicitation(params);
    }

    return null;
  }

  private async handleDynamicToolCall(params: Record<string, unknown>): Promise<{
    contentItems: Array<
      { type: 'inputText'; text: string } | { type: 'inputImage'; imageUrl: string }
    >;
    success: boolean;
  }> {
    const toolName = stringOrUndefined(params.tool) ?? '';
    const callId = stringOrUndefined(params.callId) ?? randomUUID();
    const impl = this.dynamicToolsByName.get(toolName);

    if (!impl) {
      return {
        success: false,
        contentItems: [{ type: 'inputText', text: `Unknown dynamic tool: ${toolName}` }],
      };
    }

    const args = asRecord(params.arguments);
    const turn = this.activeTurn;
    const signal = turn?.signal ?? new AbortController().signal;

    try {
      const result = await impl.execute(args, {
        chatId: this.opts.chatId,
        callId,
        signal,
        reportProgress: (progress) => {
          turn?.callbacks.onToolUpdate?.({
            id: callId,
            name: toolName,
            partialResult: progress,
          });
        },
      });
      const contentItems = result.content.map((item) => {
        if (item.type === 'text') {
          return { type: 'inputText' as const, text: item.text };
        }
        return {
          type: 'inputImage' as const,
          imageUrl: `data:${item.mimeType};base64,${item.data}`,
        };
      });
      return {
        contentItems,
        success: result.isError !== true,
      };
    } catch (err) {
      return {
        success: false,
        contentItems: [
          {
            type: 'inputText',
            text: err instanceof Error ? err.message : String(err),
          },
        ],
      };
    }
  }

  private async handleChatgptAuthRefresh(params: Record<string, unknown>): Promise<unknown> {
    if (!this.config.chatgptAuthTokens) {
      throw new Error('No partner chatgptAuthTokens provider configured.');
    }
    const refreshed = await this.config.chatgptAuthTokens({
      reason: stringOrUndefined(params.reason) ?? 'unauthorized',
      previousAccountId: stringOrUndefined(params.previousAccountId) ?? null,
    });
    return {
      accessToken: refreshed.accessToken,
      chatgptAccountId: refreshed.chatgptAccountId,
      chatgptPlanType: refreshed.chatgptPlanType ?? null,
    };
  }

  private async evaluateGuardIfConfigured(
    toolName: string,
    toolInput: Record<string, unknown>,
    toolUseId?: string,
    cwd?: string,
  ): Promise<GuardEvaluation> {
    if (!this.config.evaluateGuard) {
      return { decision: 'allow' };
    }
    return this.config.evaluateGuard(
      {
        tool_name: toolName,
        tool_input: toolInput,
        ...(toolUseId ? { tool_use_id: toolUseId } : {}),
        cwd: cwd ?? this.opts.cwd,
      },
      {
        workspaceCwd: this.opts.cwd,
        extraDenyPaths: this.opts.hardDenyPaths,
        chatId: this.opts.chatId,
      },
    );
  }

  private async handleCommandApproval(
    params: Record<string, unknown>,
  ): Promise<{ decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel' }> {
    const itemId = stringOrUndefined(params.itemId) ?? randomUUID();
    const requestId = stringOrUndefined(params.approvalId) ?? itemId;
    const command = stringOrUndefined(params.command) ?? '';
    const cwd = stringOrUndefined(params.cwd) ?? this.opts.cwd;
    const reason = stringOrUndefined(params.reason);

    // Always run guardrails first (even in `full` mode) so codeRules & hardDeny cannot be bypassed.
    const guard = await this.evaluateGuardIfConfigured(
      'Bash',
      { command, cwd, commandActions: params.commandActions },
      itemId,
      cwd,
    );
    if (guard.decision === 'deny') {
      return { decision: 'decline' };
    }

    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted) {
      return { decision: turn?.aborted ? 'cancel' : 'decline' };
    }

    if (this.permissionMode === 'full') {
      return { decision: 'accept' };
    }

    const decision = await turn.callbacks.requestApproval({
      requestId,
      toolCallId: itemId,
      toolName: 'commandExecution',
      title: command ? `Run command: ${command}` : 'Allow command execution?',
      ...(reason ? { description: reason } : {}),
      input: {
        command,
        cwd,
        ...(params.commandActions !== undefined ? { commandActions: params.commandActions } : {}),
      },
      kind: 'command',
    });

    if (decision.approved) {
      const persistent =
        decision.scope === 'session' || decision.scope === 'chat' || decision.scope === 'project';
      return { decision: persistent ? 'acceptForSession' : 'accept' };
    }
    return { decision: decision.stopped ? 'cancel' : 'decline' };
  }

  private async handleFileChangeApproval(
    params: Record<string, unknown>,
  ): Promise<{ decision: 'accept' | 'acceptForSession' | 'decline' | 'cancel' }> {
    const itemId = stringOrUndefined(params.itemId) ?? randomUUID();
    const reason = stringOrUndefined(params.reason);
    const grantRoot = stringOrUndefined(params.grantRoot);
    const changes =
      this.fileChangesByItemId.get(itemId) ??
      (Array.isArray(params.changes) ? (params.changes as CodexFileUpdateChange[]) : []);

    // Run guardrails on every changed file (and grantRoot if present), even in `full` mode.
    if (changes.length > 0) {
      for (const change of changes) {
        const guard = await this.evaluateGuardIfConfigured(
          'Edit',
          {
            file_path: change.path,
            path: change.path,
            diff: change.diff ?? '',
            content: change.diff ?? '',
          },
          itemId,
          this.opts.cwd,
        );
        if (guard.decision === 'deny') {
          return { decision: 'decline' };
        }
      }
    }
    if (grantRoot) {
      const guard = await this.evaluateGuardIfConfigured(
        'Write',
        { file_path: grantRoot, path: grantRoot },
        itemId,
        this.opts.cwd,
      );
      if (guard.decision === 'deny') {
        return { decision: 'decline' };
      }
    }

    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted) {
      return { decision: turn?.aborted ? 'cancel' : 'decline' };
    }

    if (this.permissionMode === 'full') {
      return { decision: 'accept' };
    }

    const decision = await turn.callbacks.requestApproval({
      requestId: itemId,
      toolCallId: itemId,
      toolName: 'fileChange',
      title: reason ?? 'Allow file changes?',
      ...(grantRoot ? { description: `Grant write root: ${grantRoot}` } : {}),
      input: {
        ...(grantRoot ? { grantRoot } : {}),
        ...(changes.length > 0 ? { changes } : {}),
      },
      kind: 'file_change',
    });

    if (decision.approved) {
      const persistent =
        decision.scope === 'session' || decision.scope === 'chat' || decision.scope === 'project';
      return { decision: persistent ? 'acceptForSession' : 'accept' };
    }
    return { decision: decision.stopped ? 'cancel' : 'decline' };
  }

  private async handlePermissionsApproval(params: Record<string, unknown>): Promise<{
    permissions: Record<string, unknown>;
    scope: 'turn' | 'session';
  }> {
    const itemId = stringOrUndefined(params.itemId) ?? randomUUID();
    const reason = stringOrUndefined(params.reason);
    const requestedPermissions = asRecord(params.permissions);

    // Check fileSystem roots against guardrails first (even in `full` mode).
    const fsPerms = asRecord(requestedPermissions.fileSystem);
    const writePaths = Array.isArray(fsPerms.write) ? fsPerms.write : [];
    const readPaths = Array.isArray(fsPerms.read) ? fsPerms.read : [];
    for (const p of [...writePaths, ...readPaths]) {
      if (typeof p !== 'string') continue;
      const guard = await this.evaluateGuardIfConfigured(
        writePaths.includes(p) ? 'Write' : 'Read',
        { file_path: p, path: p },
        itemId,
        this.opts.cwd,
      );
      if (guard.decision === 'deny') {
        return { permissions: {}, scope: 'turn' };
      }
    }

    const turn = this.activeTurn;
    if (this.disposed || !turn || turn.aborted) {
      return { permissions: {}, scope: 'turn' };
    }

    if (this.permissionMode === 'full') {
      return { permissions: requestedPermissions, scope: 'turn' };
    }

    const decision = await turn.callbacks.requestApproval({
      requestId: itemId,
      toolCallId: itemId,
      toolName: 'permissions',
      title: reason ?? 'Allow additional permissions?',
      input: requestedPermissions,
      kind: 'permission',
    });

    if (!decision.approved) {
      return { permissions: {}, scope: 'turn' };
    }

    const scope: 'turn' | 'session' =
      decision.scope === 'session' || decision.scope === 'chat' || decision.scope === 'project'
        ? 'session'
        : 'turn';

    return {
      permissions: decision.updatedInput ?? requestedPermissions,
      scope,
    };
  }

  private async handleRequestUserInput(params: Record<string, unknown>): Promise<{
    answers: Record<string, { answers: string[] }>;
  }> {
    const itemId = stringOrUndefined(params.itemId) ?? randomUUID();
    const rawQuestions = Array.isArray(params.questions) ? params.questions : [];
    const turn = this.activeTurn;
    if (!turn) {
      return { answers: {} };
    }

    const questions = rawQuestions.map((raw, idx) => {
      const q = asRecord(raw);
      const id = stringOrUndefined(q.id) ?? `q_${idx}`;
      const question = stringOrUndefined(q.question) ?? '';
      const rawOptions = Array.isArray(q.options) ? q.options : [];
      const options = rawOptions.map((opt) => {
        const o = asRecord(opt);
        return {
          label: stringOrUndefined(o.label) ?? '',
          ...(typeof o.description === 'string' ? { description: o.description } : {}),
        };
      });
      const header = stringOrUndefined(q.header);
      return {
        id,
        ...(header ? { header } : {}),
        question,
        ...(options.length > 0 ? { options } : {}),
        ...(typeof q.isOther === 'boolean' ? { allowFreeform: q.isOther } : {}),
      };
    });

    const firstHeader =
      rawQuestions.length > 0 ? stringOrUndefined(asRecord(rawQuestions[0]).header) : undefined;

    const decision = await turn.callbacks.requestApproval({
      requestId: itemId,
      toolCallId: itemId,
      toolName: 'requestUserInput',
      title: firstHeader ?? 'Codex has a question',
      input: params,
      kind: 'question',
      questions,
    });

    if (!decision.approved || !decision.answers) {
      return { answers: {} };
    }

    const formatted: Record<string, { answers: string[] }> = {};
    for (const [qId, val] of Object.entries(decision.answers)) {
      formatted[qId] = { answers: Array.isArray(val) ? val : [val] };
    }
    return { answers: formatted };
  }

  private async handleMcpElicitation(params: Record<string, unknown>): Promise<{
    action: 'accept' | 'decline' | 'cancel';
    content: unknown;
    _meta: null;
  }> {
    const serverName = stringOrUndefined(params.serverName) ?? 'mcp';
    const turn = this.activeTurn;
    if (!turn) {
      return { action: 'decline', content: null, _meta: null };
    }

    const title = stringOrUndefined(params.title) ?? `MCP server "${serverName}" requests input`;
    const description = stringOrUndefined(params.message) ?? stringOrUndefined(params.description);

    const decision = await turn.callbacks.requestApproval({
      requestId:
        stringOrUndefined(params.elicitationId) ?? `elicitation:${randomUUID().slice(0, 8)}`,
      toolName: `mcp:${serverName}`,
      title,
      ...(description ? { description } : {}),
      input: params,
      kind: 'elicitation',
    });

    if (!decision.approved) {
      return {
        action: decision.stopped ? 'cancel' : 'decline',
        content: null,
        _meta: null,
      };
    }

    return {
      action: 'accept',
      content: decision.updatedInput ?? decision.answers ?? {},
      _meta: null,
    };
  }

  // -------------------------------------------------------------------------
  // Server notifications (streaming deltas, items, diffs, usage, completion)
  // -------------------------------------------------------------------------

  private handleNotification(method: string, rawParams: unknown): void {
    const params = asRecord(rawParams);
    const turn = this.activeTurn;

    if (method === 'thread/tokenUsage/updated') {
      this.handleTokenUsageUpdated(params, turn);
      return;
    }

    if (!turn) return;

    if (method === 'turn/started') {
      const t = asRecord(params.turn);
      const id = stringOrUndefined(t.id);
      if (id) {
        turn.codexTurnId = id;
        if (turn.aborted && !turn.interruptSent) {
          turn.interruptSent = true;
          void this.rpc
            .request('turn/interrupt', { threadId: this.threadId, turnId: id })
            .catch(() => {});
        }
      }
      return;
    }

    if (method === 'item/agentMessage/delta') {
      const delta = stringOrUndefined(params.delta);
      if (delta) {
        const itemId = stringOrUndefined(params.itemId);
        if (itemId && turn.activeAgentMessageId && itemId !== turn.activeAgentMessageId) {
          turn.activeAgentMessageId = itemId;
          turn.sawDeltaForCurrentAgentMessage = false;
        }
        if (!turn.sawDeltaForCurrentAgentMessage) {
          if (turn.finalText.length > 0 && !turn.finalText.endsWith('\n')) {
            turn.finalText += '\n\n';
            turn.callbacks.onTextDelta('\n\n');
          }
          turn.sawDeltaForCurrentAgentMessage = true;
          if (itemId && !turn.activeAgentMessageId) {
            turn.activeAgentMessageId = itemId;
          }
        }
        turn.sawTextDelta = true;
        turn.finalText += delta;
        turn.callbacks.onTextDelta(delta);
      }
      return;
    }

    if (method === 'item/reasoning/summaryTextDelta' || method === 'item/reasoning/textDelta') {
      const delta = stringOrUndefined(params.delta);
      if (delta) {
        turn.sawThinkingDelta = true;
        turn.finalThinking += delta;
        turn.callbacks.onThinkingDelta(delta);
      }
      return;
    }

    if (method === 'item/commandExecution/outputDelta') {
      const itemId = stringOrUndefined(params.itemId);
      const delta = stringOrUndefined(params.delta);
      if (itemId && delta !== undefined) {
        turn.callbacks.onToolUpdate?.({
          id: itemId,
          name: this.toolNamesByItemId.get(itemId) ?? 'commandExecution',
          partialResult: delta,
        });
      }
      return;
    }

    if (method === 'item/mcpToolCall/progress') {
      const itemId = stringOrUndefined(params.itemId);
      if (itemId) {
        turn.callbacks.onToolUpdate?.({
          id: itemId,
          name: this.toolNamesByItemId.get(itemId) ?? 'mcpToolCall',
          partialResult: params.message ?? params,
        });
      }
      return;
    }

    if (method === 'item/fileChange/outputDelta' || method === 'item/fileChange/patchUpdated') {
      const itemId = stringOrUndefined(params.itemId);
      if (itemId) {
        turn.callbacks.onToolUpdate?.({
          id: itemId,
          name: 'fileChange',
          partialResult: params.delta ?? params,
        });
      }
      return;
    }

    if (method === 'turn/diff/updated') {
      const diff = stringOrUndefined(params.diff);
      if (diff !== undefined) {
        turn.callbacks.onDiff?.({ unifiedDiff: diff });
      }
      return;
    }

    if (method === 'item/started') {
      this.handleItemStarted(asRecord(params.item), turn);
      return;
    }

    if (method === 'item/completed') {
      this.handleItemCompleted(asRecord(params.item), turn);
      return;
    }

    if (method === 'error') {
      const errObj = asRecord(params.error);
      const msg = stringOrUndefined(errObj.message);
      if (msg && params.willRetry !== true) {
        turn.turnError = msg;
      }
      return;
    }

    if (method === 'turn/completed') {
      this.handleTurnCompleted(params, turn);
    }
  }

  private handleItemStarted(item: Record<string, unknown>, turn: ActiveCodexTurn): void {
    const type = stringOrUndefined(item.type);
    const id = stringOrUndefined(item.id) ?? randomUUID();

    if (type === 'agentMessage') {
      turn.activeAgentMessageId = id;
      turn.sawDeltaForCurrentAgentMessage = false;
      return;
    }

    if (type === 'commandExecution') {
      const command = stringOrUndefined(item.command) ?? '';
      const cwd = stringOrUndefined(item.cwd) ?? this.opts.cwd;
      this.toolNamesByItemId.set(id, 'commandExecution');
      turn.callbacks.onToolStart({
        id,
        name: 'commandExecution',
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
      return;
    }

    if (type === 'fileChange') {
      const changes = Array.isArray(item.changes) ? (item.changes as CodexFileUpdateChange[]) : [];
      this.toolNamesByItemId.set(id, 'fileChange');
      this.fileChangesByItemId.set(id, changes);
      turn.callbacks.onToolStart({
        id,
        name: 'fileChange',
        input: { changes },
      });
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
      return;
    }

    if (type === 'mcpToolCall') {
      const server = stringOrUndefined(item.server) ?? 'mcp';
      const tool = stringOrUndefined(item.tool) ?? 'tool';
      const name = `${server}:${tool}`;
      this.toolNamesByItemId.set(id, name);
      turn.callbacks.onToolStart({ id, name, input: item.arguments });
      return;
    }

    if (type === 'dynamicToolCall') {
      const tool = stringOrUndefined(item.tool) ?? 'tool';
      this.toolNamesByItemId.set(id, tool);
      turn.callbacks.onToolStart({ id, name: tool, input: item.arguments });
      return;
    }

    if (type === 'collabAgentToolCall') {
      const tool = stringOrUndefined(item.tool) ?? 'agent';
      const name = `collab:${tool}`;
      this.toolNamesByItemId.set(id, name);
      turn.callbacks.onToolStart({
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
    turn: ActiveCodexTurn,
    toolName: string,
    toolInput: Record<string, unknown>,
    itemId: string,
    cwd: string,
  ): Promise<void> {
    const evaluation = await this.evaluateGuardIfConfigured(toolName, toolInput, itemId, cwd);
    if (evaluation.decision === 'deny' && !turn.settled && !turn.guardViolation) {
      turn.guardViolation = evaluation.reason;
      if (turn.codexTurnId && !turn.interruptSent) {
        turn.interruptSent = true;
        void this.rpc
          .request('turn/interrupt', {
            threadId: this.threadId,
            turnId: turn.codexTurnId,
          })
          .catch(() => {});
      }
    }
  }

  private handleItemCompleted(item: Record<string, unknown>, turn: ActiveCodexTurn): void {
    const type = stringOrUndefined(item.type);
    const id = stringOrUndefined(item.id) ?? '';
    if (id) this.toolNamesByItemId.delete(id);

    if (type === 'agentMessage') {
      const text = stringOrUndefined(item.text);
      if (text && !turn.sawDeltaForCurrentAgentMessage) {
        if (turn.finalText.length > 0 && !turn.finalText.endsWith('\n')) {
          turn.finalText += '\n\n';
          turn.callbacks.onTextDelta('\n\n');
        }
        turn.finalText += text;
        turn.callbacks.onTextDelta(text);
      }
      turn.activeAgentMessageId = undefined;
      turn.sawDeltaForCurrentAgentMessage = false;
      return;
    }

    if (type === 'reasoning') {
      if (!turn.sawThinkingDelta) {
        const parts: string[] = [];
        if (Array.isArray(item.summary)) {
          for (const s of item.summary) {
            if (typeof s === 'string') parts.push(s);
          }
        }
        if (Array.isArray(item.content)) {
          for (const c of item.content) {
            if (typeof c === 'string') parts.push(c);
          }
        }
        const combined = parts.join('\n');
        if (combined) {
          turn.finalThinking += combined;
          turn.callbacks.onThinkingDelta(combined);
        }
      }
      return;
    }

    if (type === 'commandExecution') {
      const exitCode = numberOrUndefined(item.exitCode);
      const status = stringOrUndefined(item.status);
      turn.callbacks.onToolEnd({
        id,
        name: 'commandExecution',
        output: stringOrUndefined(item.aggregatedOutput) ?? '',
        details: {
          exitCode: exitCode ?? null,
          durationMs: numberOrUndefined(item.durationMs) ?? null,
          status: status ?? null,
        },
        isError:
          status === 'failed' ||
          status === 'declined' ||
          (exitCode !== undefined && exitCode !== 0),
      });
      return;
    }

    if (type === 'fileChange') {
      const changes = Array.isArray(item.changes) ? (item.changes as CodexFileUpdateChange[]) : [];
      const status = stringOrUndefined(item.status);
      const diffParts = changes
        .map((c) => (typeof c.diff === 'string' ? c.diff : ''))
        .filter(Boolean);
      const unifiedDiff = diffParts.length > 0 ? diffParts.join('\n') : undefined;

      turn.callbacks.onToolEnd({
        id,
        name: 'fileChange',
        output: changes,
        details: { status: status ?? null },
        isError: status === 'failed' || status === 'declined',
        ...(unifiedDiff ? { diff: unifiedDiff } : {}),
      });
      this.fileChangesByItemId.delete(id);
      return;
    }

    if (type === 'mcpToolCall') {
      const server = stringOrUndefined(item.server) ?? 'mcp';
      const tool = stringOrUndefined(item.tool) ?? 'tool';
      const name = `${server}:${tool}`;
      const status = stringOrUndefined(item.status);
      const resultObj =
        item.result && typeof item.result === 'object' && !Array.isArray(item.result)
          ? (item.result as Record<string, unknown>)
          : undefined;
      const isError = status === 'failed' || item.error != null || resultObj?.isError === true;
      const details =
        !isError && resultObj && resultObj.structuredContent !== undefined
          ? resultObj.structuredContent
          : {
            server,
            tool,
            durationMs: numberOrUndefined(item.durationMs) ?? null,
            status: status ?? null,
          };
      turn.callbacks.onToolEnd({
        id,
        name,
        output: item.error != null ? item.error : item.result,
        details,
        isError,
      });
      return;
    }

    if (type === 'dynamicToolCall') {
      const tool = stringOrUndefined(item.tool) ?? 'tool';
      const status = stringOrUndefined(item.status);
      const isError = item.success === false || status === 'failed';
      turn.callbacks.onToolEnd({
        id,
        name: tool,
        output: item.contentItems ?? null,
        details: {
          durationMs: numberOrUndefined(item.durationMs) ?? null,
          status: status ?? null,
          success: typeof item.success === 'boolean' ? item.success : null,
        },
        isError,
      });
      return;
    }

    if (type === 'collabAgentToolCall') {
      const tool = stringOrUndefined(item.tool) ?? 'agent';
      const name = `collab:${tool}`;
      const status = stringOrUndefined(item.status);
      turn.callbacks.onToolEnd({
        id,
        name,
        output: item.agentsStates ?? null,
        details: {
          status: status ?? null,
          receiverThreadIds: item.receiverThreadIds ?? [],
        },
        isError: status === 'failed',
      });
    }
  }

  private handleTokenUsageUpdated(
    params: Record<string, unknown>,
    turn: ActiveCodexTurn | undefined,
  ): void {
    const tokenUsage = asRecord(params.tokenUsage);
    const total = asRecord(tokenUsage.total) as CodexTokenUsageBreakdown;
    const last = asRecord(tokenUsage.last) as CodexTokenUsageBreakdown;
    const modelContextWindow = numberOrUndefined(tokenUsage.modelContextWindow);

    const breakdown =
      last.inputTokens !== undefined || last.outputTokens !== undefined ? last : total;

    const usage: DriverUsage = {
      inputTokens: breakdown.inputTokens ?? 0,
      outputTokens: breakdown.outputTokens ?? 0,
      ...(typeof breakdown.cachedInputTokens === 'number'
        ? { cacheReadTokens: breakdown.cachedInputTokens }
        : {}),
      ...(typeof breakdown.cacheWriteInputTokens === 'number'
        ? { cacheWriteTokens: breakdown.cacheWriteInputTokens }
        : {}),
      ...(typeof breakdown.reasoningOutputTokens === 'number'
        ? { thinkingTokens: breakdown.reasoningOutputTokens }
        : {}),
      totalTokens:
        breakdown.totalTokens ?? (breakdown.inputTokens ?? 0) + (breakdown.outputTokens ?? 0),
    };

    if (turn) {
      turn.lastUsage = usage;
      turn.callbacks.onUsage?.(usage);
    }

    if (modelContextWindow !== undefined && modelContextWindow > 0) {
      const tokens = total.totalTokens ?? breakdown.totalTokens ?? 0;
      const contextUsage: DriverContextUsage = {
        tokens,
        contextWindow: modelContextWindow,
        percent: Math.round((tokens / modelContextWindow) * 100),
      };
      this.lastContextUsage = contextUsage;
      turn?.callbacks.onContextUsage?.(contextUsage);
    }
  }

  private handleTurnCompleted(params: Record<string, unknown>, turn: ActiveCodexTurn): void {
    const threadId = stringOrUndefined(params.threadId);
    if (threadId && this.threadId && threadId !== this.threadId) {
      return;
    }

    const turnObj = asRecord(params.turn);
    const completedTurnId = stringOrUndefined(turnObj.id);
    if (completedTurnId && turn.codexTurnId && completedTurnId !== turn.codexTurnId) {
      return;
    }
    const status = stringOrUndefined(turnObj.status);
    const errObj = asRecord(turnObj.error);
    const errMsg = stringOrUndefined(errObj.message);

    let stopReason: DriverTurnResult['stopReason'] = 'stop';
    let errorMessage: string | undefined;

    if (turn.guardViolation) {
      stopReason = 'error';
      errorMessage = turn.guardViolation;
    } else if (status === 'interrupted' || turn.aborted) {
      stopReason = 'aborted';
    } else if (status === 'failed') {
      stopReason = 'error';
      errorMessage = errMsg ?? turn.turnError ?? 'Codex turn failed.';
    } else {
      stopReason = 'stop';
    }

    this.settleTurn(turn, {
      finalText: turn.finalText,
      ...(turn.finalThinking ? { finalThinking: turn.finalThinking } : {}),
      ...(turn.lastUsage ? { usage: turn.lastUsage } : {}),
      stopReason,
      ...(errorMessage ? { errorMessage } : {}),
      externalSession: this.externalSessionRef,
    });
  }

  private handleTurnAbort(turn: ActiveCodexTurn): void {
    if (turn.settled) return;
    turn.aborted = true;

    if (turn.codexTurnId && !turn.interruptSent) {
      turn.interruptSent = true;
      void this.rpc
        .request('turn/interrupt', {
          threadId: this.threadId,
          turnId: turn.codexTurnId,
        })
        .catch(() => {});
    }

    const graceMs = this.config.abortGraceMs ?? DEFAULT_ABORT_GRACE_MS;
    turn.abortTimer = setTimeout(() => {
      if (!turn.settled) {
        // Close the stalled app-server transport so a delayed `turn/completed`
        // cannot terminate a subsequent turn on this session.
        void this.rpc.close().catch(() => {});
        this.settleTurn(turn, {
          finalText: turn.finalText,
          ...(turn.finalThinking ? { finalThinking: turn.finalThinking } : {}),
          ...(turn.lastUsage ? { usage: turn.lastUsage } : {}),
          stopReason: 'aborted',
          externalSession: this.externalSessionRef,
        });
      }
    }, graceMs);
    turn.abortTimer.unref?.();
  }

  private settleTurn(turn: ActiveCodexTurn, result: DriverTurnResult): void {
    if (turn.settled) return;
    turn.settled = true;
    if (turn.abortTimer) {
      clearTimeout(turn.abortTimer);
      turn.abortTimer = undefined;
    }
    turn.signal.removeEventListener('abort', turn.onAbort);
    if (this.activeTurn === turn) {
      this.activeTurn = undefined;
    }
    turn.resolve(result);
  }
}

function positiveNumberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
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
    const contextWindow =
      positiveNumberOrUndefined(m.contextWindow) ??
      positiveNumberOrUndefined(m.context_window) ??
      positiveNumberOrUndefined(m.modelContextWindow) ??
      positiveNumberOrUndefined(m.maxContextTokens) ??
      DEFAULT_CODEX_CONTEXT_WINDOW;
    const displayName = typeof m.displayName === 'string' ? m.displayName.trim() : '';
    const info: ModelInfo = {
      provider: CODEX_PROVIDER,
      id,
      name: displayName || id,
      harness: 'codex',
      harnessName: CODEX_DISPLAY_NAME,
      supportsImages: modalities.length === 0 || modalities.includes('image'),
      contextWindow,
    };
    if (m.isDefault === true || m.is_default === true) {
      defaults.push(info);
    } else {
      rest.push(info);
    }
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
      if (remaining <= 0) {
        throw new Error('Codex model/list probe timed out.');
      }
      requestTimeoutMs = remaining;
    }

    const params: Record<string, unknown> = {
      includeHidden: false,
      limit: CODEX_MODEL_LIST_PAGE_LIMIT,
      ...(cursor ? { cursor } : {}),
    };
    const res = await rpc.request<CodexModelListResponse>('model/list', params, requestTimeoutMs);
    if (Array.isArray(res?.data)) {
      allRecords.push(...res.data);
    }

    const nextCursor =
      typeof res?.nextCursor === 'string' && res.nextCursor.length > 0 ? res.nextCursor : undefined;
    if (!nextCursor || seenCursors.has(nextCursor)) {
      break;
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return mapCodexModelList(allRecords);
}

/**
 * Out-of-band read-only model discovery via a short-lived `codex app-server`
 * subprocess (`initialize` -> `initialized` -> paginated `model/list`).
 * Never creates a thread, bounds total execution to `timeoutMs` (default 3s),
 * and guarantees clean subprocess teardown.
 */
export async function probeCodexCliModels(
  options: ProbeCodexCliModelsOptions,
): Promise<ModelInfo[] | undefined> {
  if (!options.binaryPath) return undefined;

  const timeoutMs = options.timeoutMs ?? CODEX_MODEL_PROBE_TIMEOUT_MS;
  const killGraceMs = options.killGraceMs ?? CODEX_MODEL_PROBE_KILL_GRACE_MS;
  const deadlineMs = Date.now() + timeoutMs;
  const args = options.args ? [...options.args] : ['app-server', '--listen', 'stdio://'];
  const env = scrubHarnessEnv(process.env, options.env);

  let rpc: CodexRpcClient;
  try {
    const spawnClient = options.spawnClient ?? CodexRpcClient.spawn;
    rpc = spawnClient({
      command: options.binaryPath,
      args,
      cwd: options.cwd,
      env,
      defaultTimeoutMs: timeoutMs,
      killGraceMs,
      onStderr: options.onStderr,
    });
  } catch {
    return undefined;
  }

  if (options.chatgptAuthTokens) {
    const tokenProvider = options.chatgptAuthTokens;
    rpc.onRequest(async (method, rawParams) => {
      if (method === 'account/chatgptAuthTokens/refresh') {
        const params = asRecord(rawParams);
        const refreshed = await tokenProvider({
          reason: stringOrUndefined(params.reason) ?? 'unauthorized',
          previousAccountId: stringOrUndefined(params.previousAccountId) ?? null,
        });
        return {
          accessToken: refreshed.accessToken,
          chatgptAccountId: refreshed.chatgptAccountId,
          chatgptPlanType: refreshed.chatgptPlanType ?? null,
        };
      }
      return null;
    });
  }

  let overallTimer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<'timeout'>((resolve) => {
    overallTimer = setTimeout(() => {
      resolve('timeout');
    }, timeoutMs);
    overallTimer.unref?.();
  });

  const runProbe = async (): Promise<ModelInfo[] | undefined> => {
    const initRemaining = Math.max(1, deadlineMs - Date.now());
    await rpc.request(
      'initialize',
      {
        clientInfo: { name: 'constructive', title: 'Constructive', version: '0.1.0' },
        capabilities: { experimentalApi: true, optOutNotificationMethods: [] },
      },
      initRemaining,
    );
    rpc.notify('initialized');
    const models = await fetchCodexModelsFromRpc(rpc, { deadlineMs });
    return models.length > 0 ? models : undefined;
  };

  try {
    const outcome = await Promise.race([
      runProbe().then(
        (models) => ({ ok: true as const, models }),
        () => ({ ok: false as const }),
      ),
      timeoutPromise.then(() => ({ ok: false as const })),
    ]);
    return outcome.ok ? outcome.models : undefined;
  } finally {
    if (overallTimer !== undefined) {
      clearTimeout(overallTimer);
    }
    await rpc.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// CodexDriver factory
// ---------------------------------------------------------------------------

export function createCodexDriver(config: CodexDriverConfig = {}): AgentDriver {
  let cachedModels: ModelInfo[] = [...DEFAULT_CODEX_MODELS];
  const activeSessions = new Set<CodexDriverSession>();
  const probedModelsCache = new Map<string, { models: ModelInfo[]; fetchedAt: number }>();
  const lastAuthSummaryByBinary = new Map<string, string>();
  let lastProbedBinaryPath: string | undefined;

  const modelCacheKey = (binaryPath: string, authSummary?: string): string =>
    `${binaryPath}\0${authSummary ?? ''}`;

  const mergedBaseEnv = (): Record<string, string | undefined> => ({
    ...process.env,
    ...config.env,
  });

  const resolveBinary = async (
    env: Record<string, string | undefined>,
  ): Promise<string | undefined> => {
    const requested = config.binaryPath ?? 'codex';
    return findExecutableOnPath(requested, env.PATH);
  };

  const probeVersion = async (binaryPath: string): Promise<string | undefined> => {
    if (config.probeBinaryVersion) return await config.probeBinaryVersion(binaryPath);
    try {
      const { stdout, stderr } = await execFileAsync(binaryPath, ['--version'], {
        timeout: 2_000,
      });
      return parseSemver(`${stdout}\n${stderr}`);
    } catch {
      return undefined;
    }
  };

  const detectAuthReadiness = async (
    env: Record<string, string | undefined>,
  ): Promise<{ authState: HarnessStatus['authState']; authSummary?: string }> => {
    // Strictly read-only. Never initiates raw browser ChatGPT OAuth.
    if (config.chatgptAuthTokens) {
      return { authState: 'ready', authSummary: 'Sign in with ChatGPT partner tokens' };
    }
    if (env.OPENAI_API_KEY || env.CODEX_API_KEY) {
      return { authState: 'ready', authSummary: 'OpenAI API key' };
    }
    if (env.CODEX_ACCESS_TOKEN) {
      return { authState: 'ready', authSummary: 'Enterprise Codex token' };
    }
    if (env.OPENAI_BASE_URL && (env.OPENAI_API_KEY || env.CODEX_API_KEY || env.OPENAI_AUTH_TOKEN)) {
      return { authState: 'ready', authSummary: 'Gateway provider' };
    }
    const codexHome = env.CODEX_HOME || join(homedir(), '.codex');
    if (await fileExists(join(codexHome, 'auth.json'))) {
      return { authState: 'ready', authSummary: 'Pre-authenticated local credentials' };
    }
    return { authState: 'unauthenticated' };
  };

  const refreshModelsForBinary = async (
    binaryPath: string,
    env: Record<string, string | undefined>,
    authSummary?: string,
    opts?: DriverProbeOptions,
  ): Promise<void> => {
    // Keep mocked unit tests fast & hermetic unless they explicitly inject `probeModels`.
    if (config.spawnClient !== undefined && config.probeModels === undefined) {
      return;
    }

    const cacheKey = modelCacheKey(binaryPath, authSummary);
    lastProbedBinaryPath = binaryPath;
    lastAuthSummaryByBinary.set(binaryPath, authSummary ?? '');

    const cached = probedModelsCache.get(cacheKey);
    if (!opts?.force && cached && Date.now() - cached.fetchedAt < MODEL_PROBE_CACHE_TTL_MS) {
      cachedModels = [...cached.models];
      return;
    }

    let discovered: ModelInfo[] | undefined;
    try {
      discovered = config.probeModels
        ? await config.probeModels({ binaryPath, env, authSummary })
        : await probeCodexCliModels({
          binaryPath,
          args: config.args,
          env: config.env,
          chatgptAuthTokens: config.chatgptAuthTokens,
          onStderr: config.onStderr,
        });
    } catch {
      discovered = undefined;
    }

    if (discovered && discovered.length > 0) {
      probedModelsCache.set(cacheKey, { models: [...discovered], fetchedAt: Date.now() });
      cachedModels = [...discovered];
    } else if (cached) {
      cachedModels = [...cached.models];
    }
  };

  return {
    id: 'codex',
    name: CODEX_DISPLAY_NAME,
    capabilities: CODEX_CAPABILITIES,

    async probe(opts?: DriverProbeOptions): Promise<HarnessStatus> {
      const env = mergedBaseEnv();
      const binaryPath = await resolveBinary(env);
      if (!binaryPath) {
        return {
          id: 'codex',
          name: CODEX_DISPLAY_NAME,
          installed: false,
          authState: 'not_installed',
          complianceNote: CODEX_COMPLIANCE_NOTE,
          models: [],
        };
      }

      const version = await probeVersion(binaryPath);
      if (version && compareSemver(version, CODEX_MIN_VERSION) < 0) {
        return {
          id: 'codex',
          name: CODEX_DISPLAY_NAME,
          installed: true,
          binaryPath,
          version,
          authState: 'unsupported_version',
          complianceNote: CODEX_COMPLIANCE_NOTE,
          models: [],
          error: `Codex binary ${version} is older than minimum supported ${CODEX_MIN_VERSION}.`,
        };
      }

      const { authState, authSummary } = await detectAuthReadiness(env);
      if (authState === 'ready') {
        await refreshModelsForBinary(binaryPath, env, authSummary, opts);
      }

      return {
        id: 'codex',
        name: CODEX_DISPLAY_NAME,
        installed: true,
        binaryPath,
        ...(version ? { version } : {}),
        authState,
        ...(authSummary ? { authSummary } : {}),
        complianceNote: CODEX_COMPLIANCE_NOTE,
        models: authState === 'ready' ? [...cachedModels] : [],
      };
    },

    async listModels(): Promise<ModelInfo[]> {
      return [...cachedModels];
    },

    async createSession(opts: DriverSessionOptions): Promise<AgentDriverSession> {
      const spawnArgs: string[] = config.args
        ? [...config.args]
        : ['app-server', '--listen', 'stdio://'];

      const baseEnv = mergedBaseEnv();
      const resolvedBinaryPath = (await resolveBinary(baseEnv)) ?? lastProbedBinaryPath;
      const hasSessionAuthOverride = Boolean(
        opts.env && Object.keys(opts.env).some((k) => CODEX_AUTH_ENV_KEYS.has(k.toUpperCase())),
      );
      let sessionCacheAuthSummary = resolvedBinaryPath
        ? lastAuthSummaryByBinary.get(resolvedBinaryPath)
        : undefined;
      if (resolvedBinaryPath && sessionCacheAuthSummary === undefined && !hasSessionAuthOverride) {
        const detected = await detectAuthReadiness(baseEnv);
        sessionCacheAuthSummary = detected.authSummary ?? '';
        lastAuthSummaryByBinary.set(resolvedBinaryPath, sessionCacheAuthSummary);
      }

      const envOverrides: Record<string, string | undefined> = {
        ...config.env,
        ...opts.env,
      };

      // Wire Streamable HTTP MCP server via `-c mcp_servers.<name>.*` config overrides.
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

      const spawnEnv = scrubHarnessEnv(process.env, envOverrides);

      const spawnClient = config.spawnClient ?? CodexRpcClient.spawn;
      const rpc = spawnClient({
        command: config.binaryPath ?? 'codex',
        args: spawnArgs,
        cwd: opts.cwd,
        env: spawnEnv,
        defaultTimeoutMs: config.requestTimeoutMs,
        onStderr: config.onStderr,
      });

      const session = new CodexDriverSession(opts, config, rpc);
      try {
        await session.initialize((discovered) => {
          if (discovered.length > 0) {
            cachedModels = [...discovered];
            const binPath = resolvedBinaryPath ?? lastProbedBinaryPath;
            if (binPath && !hasSessionAuthOverride) {
              const authSummary =
                lastAuthSummaryByBinary.get(binPath) ?? sessionCacheAuthSummary ?? '';
              probedModelsCache.set(modelCacheKey(binPath, authSummary), {
                models: [...discovered],
                fetchedAt: Date.now(),
              });
            }
          }
        });
      } catch (err) {
        await rpc.close();
        throw err;
      }

      activeSessions.add(session);
      const originalDispose = session.dispose.bind(session);
      session.dispose = async () => {
        activeSessions.delete(session);
        await originalDispose();
      };
      return session;
    },

    async dispose(): Promise<void> {
      const sessions = [...activeSessions];
      activeSessions.clear();
      await Promise.allSettled(sessions.map((s) => s.dispose()));
    },
  };
}
