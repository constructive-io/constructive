// Canonical AgentDriver contract shared by Constructive Desktop, headless
// host-daemon, and all native CLI harness implementations (Antigravity ACP,
// Claude Agent SDK, Codex app-server, generic ACP, and embedded Pi).

import type { HarnessId } from '../contracts.js';
import type {
  ChatImageInput,
  ExternalSessionRef,
  HarnessStatus,
  ModelInfo,
  PermissionMode,
  ThinkingLevel,
} from '../contracts.js';

export type AgentDriverCapabilities = {
  readonly steer: boolean;
  readonly images: boolean;
  readonly compact: boolean;
  readonly nativeTools: boolean;
  readonly mcpBridge: boolean;
  readonly customApprovalCards: boolean;
  readonly resumableFromRunLog: boolean;
  readonly supportsPermissionModes: boolean;
};

export type DriverUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  thinkingTokens?: number;
  totalTokens?: number;
  costUsd?: number;
};

export type DriverContextUsage = {
  tokens: number;
  contextWindow: number;
  percent: number;
};

export type DriverApprovalRequest = {
  requestId: string;
  toolCallId?: string;
  toolName: string;
  title: string;
  description?: string;
  input?: unknown;
  kind?: 'tool' | 'command' | 'file_change' | 'permission' | 'question' | 'elicitation';
  questions?: Array<{
    id: string;
    header?: string;
    question: string;
    options?: Array<{ label: string; description?: string }>;
    multiSelect?: boolean;
    allowFreeform?: boolean;
  }>;
  desktopOnly?: boolean;
};

export type DriverApprovalDecision = {
  approved: boolean;
  scope?: 'once' | 'session' | 'chat' | 'project';
  reason?: string;
  stopped?: boolean;
  updatedInput?: Record<string, unknown>;
  answers?: Record<string, string | string[]>;
};

export type DriverTurnCallbacks = {
  onThinkingDelta(delta: string): void;
  onTextDelta(delta: string): void;
  onToolStart(tool: { id: string; name: string; input: unknown }): void;
  onToolUpdate?(update: { id: string; name: string; partialResult: unknown }): void;
  onToolEnd(result: {
    id: string;
    name?: string;
    output: unknown;
    details?: unknown;
    isError?: boolean;
    diff?: string;
  }): void;
  onDiff?(diff: { path?: string; unifiedDiff: string }): void;
  onContextUsage?(usage: DriverContextUsage): void;
  onUsage?(usage: DriverUsage): void;
  onSessionRef?(ref: ExternalSessionRef): void;
  requestApproval(req: DriverApprovalRequest): Promise<DriverApprovalDecision>;
};

export type DriverHandoffMessage = {
  role: 'user' | 'assistant';
  text: string;
};

export type TranscriptHandoff = {
  fromHarness: HarnessId;
  /** Compact plain-text summary suitable for systemPrompt.append / initial prompt. */
  summaryText: string;
  /** Structured alternating turns for Codex `thread/inject_items` or Claude `shouldQuery: false`. */
  messages: DriverHandoffMessage[];
  /** Character count of `summaryText`. */
  chars: number;
  /** True when earlier turns were omitted due to budget. */
  truncated: boolean;
};

export type LoopbackMcpEndpoint = {
  name: string;
  url: string;
  token: string;
  eager?: boolean;
};

export type DriverSessionOptions = {
  chatId: string;
  cwd: string;
  model?: { provider: string; id: string };
  thinkingLevel?: ThinkingLevel;
  permissionMode?: PermissionMode;
  /** Existing native session handle to resume on the same host. */
  resumeRef?: ExternalSessionRef;
  /** Canonical handoff payload when switching harnesses mid-thread or moving hosts. */
  handoff?: TranscriptHandoff;
  /** Constructive instructions appended to the harness's system/developer prompt. */
  systemPromptAppend?: string;
  /** Loopback Streamable HTTP MCP endpoint exposing Constructive tools. */
  mcpEndpoint?: LoopbackMcpEndpoint;
  /** Optional in-process tool list (e.g. for Claude `createSdkMcpServer` or Codex `dynamicTools`). */
  inProcessTools?: readonly LoopbackMcpTool[];
  /** Inherit user's own MCP servers / skills (opt-in; defaults to isolated). */
  inheritUserConfig?: boolean;
  /** Extra directories the harness may read/access. */
  additionalDirs?: readonly string[];
  /** Extra paths blocked by Constructive PreToolUse guardrails. */
  hardDenyPaths?: readonly string[];
  /** Optional custom hook guard command invoked on PreToolUse. */
  hookGuardCommand?: string;
  /** Host machine identifier stamped on emitted ExternalSessionRef. */
  hostMachineId?: string;
  /** Environment overrides (e.g. gateway URL / API key). */
  env?: Record<string, string>;
};

export type DriverTurnInput = {
  turnId: string;
  prompt: string;
  images?: ChatImageInput[];
  signal: AbortSignal;
  callbacks: DriverTurnCallbacks;
};

export type DriverTurnResult = {
  finalText: string;
  finalThinking?: string;
  usage?: DriverUsage;
  stopReason?: 'stop' | 'length' | 'aborted' | 'error' | 'refusal';
  errorMessage?: string;
  externalSession?: ExternalSessionRef;
};

export interface AgentDriverSession {
  readonly id: string;
  readonly harness: HarnessId;
  readonly capabilities: AgentDriverCapabilities;
  getExternalSessionRef(): ExternalSessionRef | undefined;
  runTurn(input: DriverTurnInput): Promise<DriverTurnResult>;
  steer(text: string, images?: ChatImageInput[]): Promise<boolean> | boolean;
  setModel?(provider: string, id: string): Promise<void>;
  setThinkingLevel?(level: ThinkingLevel): Promise<void>;
  setPermissionMode?(mode: PermissionMode): Promise<void>;
  compact?(): Promise<void>;
  getContextUsage?(): DriverContextUsage | undefined;
  /** True once the agent process is gone, so no turn can work here again. */
  isClosed?(): boolean;
  dispose(): Promise<void>;
}

export type DriverProbeOptions = {
  /** Bypass any cached model/readiness probes and query the underlying harness freshly. */
  force?: boolean;
};

export interface AgentDriver {
  readonly id: HarnessId;
  readonly name: string;
  readonly capabilities: AgentDriverCapabilities;
  probe(opts?: DriverProbeOptions): Promise<HarnessStatus>;
  listModels(): Promise<ModelInfo[]>;
  createSession(opts: DriverSessionOptions): Promise<AgentDriverSession>;
  dispose?(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Loopback MCP Tool & Guardrail Contracts
// ---------------------------------------------------------------------------

export type ToolEffectClass = 'none' | 'idempotent' | 'external';

export type LoopbackMcpToolResult = {
  content: Array<
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  >;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export type LoopbackMcpToolContext = {
  chatId?: string;
  callId: string;
  signal: AbortSignal;
  reportProgress(progress: { message: string; step?: number; total?: number }): void;
};

export type LoopbackMcpTool = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly effectClass?: ToolEffectClass;
  execute(
    input: Record<string, unknown>,
    ctx: LoopbackMcpToolContext,
  ): Promise<LoopbackMcpToolResult>;
};

export type GuardViolation = {
  ruleId: string;
  category: 'code-rule' | 'hard-deny';
  message: string;
  path?: string;
};

export type GuardEvaluation =
  | { decision: 'allow' }
  | { decision: 'deny'; reason: string; violation: GuardViolation };
