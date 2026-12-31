// Shared turn lifecycle, probe status, guardrail, and in-process tool helpers
// reused across ACP and Codex drivers.

import type {
  ExternalSessionRef,
  HarnessAuthState,
  HarnessId,
  HarnessStatus,
  ModelInfo,
} from '../../contracts.js';
import type {
  AgentDriverCapabilities,
  DriverContextUsage,
  DriverTurnCallbacks,
  DriverTurnResult,
  DriverUsage,
  GuardEvaluation,
  LoopbackMcpTool,
  LoopbackMcpToolResult,
} from '../types.js';
import {
  defined,
  errorMessage,
  execWithTimeout,
  type GuardEvaluator,
  parseSemver,
} from './cli-probe-utils.js';

export const STANDARD_DRIVER_CAPABILITIES: AgentDriverCapabilities = {
  steer: true,
  images: true,
  compact: true,
  nativeTools: true,
  mcpBridge: true,
  customApprovalCards: true,
  resumableFromRunLog: true,
  supportsPermissionModes: true,
};

export const makeExternalSessionRef = (
  harness: HarnessId,
  sessionId: string,
  hostMachineId?: string,
  updatedAt = Date.now(),
): ExternalSessionRef => ({
  harness,
  sessionId,
  ...(hostMachineId ? { hostMachineId } : {}),
  updatedAt,
});

export const toContextUsage = (
  tokens: number,
  contextWindow: number,
  percentage?: number,
): DriverContextUsage => ({
  tokens,
  contextWindow,
  percent:
    typeof percentage === 'number'
      ? percentage
      : contextWindow > 0
        ? Math.round((tokens / contextWindow) * 100)
        : 0,
});

export const buildTurnResult = (opts: {
  finalText: string;
  finalThinking?: string;
  usage?: DriverUsage;
  stopReason: NonNullable<DriverTurnResult['stopReason']>;
  errorMessage?: string;
  externalSession?: ExternalSessionRef;
}): DriverTurnResult => ({
  finalText: opts.finalText,
  stopReason: opts.stopReason,
  ...defined({
    finalThinking: opts.finalThinking || undefined,
    usage: opts.usage,
    errorMessage: opts.errorMessage || undefined,
  }),
  externalSession: opts.externalSession,
});

export const buildHarnessStatus = (opts: {
  id: HarnessId;
  name: string;
  installed: boolean;
  authState: HarnessAuthState;
  models: ModelInfo[];
  binaryPath?: string;
  version?: string;
  authSummary?: string;
  complianceNote?: string;
  error?: string;
}): HarnessStatus => ({
  id: opts.id,
  name: opts.name,
  installed: opts.installed,
  authState: opts.authState,
  models: opts.models,
  ...defined({
    binaryPath: opts.binaryPath,
    version: opts.version,
    authSummary: opts.authSummary,
    complianceNote: opts.complianceNote,
    error: opts.error,
  }),
});

export const notInstalledStatus = (
  id: HarnessId,
  name: string,
  complianceNote?: string,
): HarnessStatus =>
  buildHarnessStatus({
    id,
    name,
    installed: false,
    authState: 'not_installed',
    models: [],
    complianceNote,
  });

export const unsupportedVersionStatus = (
  id: HarnessId,
  name: string,
  binaryPath: string,
  version: string,
  minVersion: string,
  complianceNote?: string,
): HarnessStatus =>
  buildHarnessStatus({
    id,
    name,
    installed: true,
    binaryPath,
    version,
    authState: 'unsupported_version',
    complianceNote,
    models: [],
    error: `${name.split(' ')[0]} binary ${version} is older than minimum supported ${minVersion}.`,
  });

export async function probeCliVersion(
  binaryPath: string,
  opts?: {
    args?: readonly string[];
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
    parse?: (stdout: string, stderr: string) => string | undefined;
  },
): Promise<string | undefined> {
  try {
    const { stdout, stderr } = await execWithTimeout(binaryPath, opts?.args ?? ['--version'], {
      timeoutMs: opts?.timeoutMs ?? 2_000,
      env: opts?.env,
    });
    return opts?.parse ? opts.parse(stdout, stderr) : parseSemver(`${stdout}\n${stderr}`);
  } catch {
    return undefined;
  }
}

export async function evaluateDriverGuard(
  evaluator: GuardEvaluator | undefined,
  opts: {
    toolName: string;
    toolInput: unknown;
    toolUseId?: string;
    cwd?: string;
    workspaceCwd: string;
    extraDenyPaths?: readonly string[];
    chatId: string;
  },
): Promise<GuardEvaluation> {
  if (!evaluator) return { decision: 'allow' };
  return evaluator(
    {
      tool_name: opts.toolName,
      tool_input: opts.toolInput,
      ...(opts.toolUseId ? { tool_use_id: opts.toolUseId } : {}),
      cwd: opts.cwd || opts.workspaceCwd,
    },
    { workspaceCwd: opts.workspaceCwd, extraDenyPaths: opts.extraDenyPaths, chatId: opts.chatId },
  );
}

export async function invokeInProcessTool(
  tool: LoopbackMcpTool,
  args: Record<string, unknown>,
  ctx: { chatId: string; callId: string; signal?: AbortSignal; callbacks?: DriverTurnCallbacks },
): Promise<LoopbackMcpToolResult> {
  try {
    return await tool.execute(args, {
      chatId: ctx.chatId,
      callId: ctx.callId,
      signal: ctx.signal ?? new AbortController().signal,
      reportProgress: (partialResult) =>
        ctx.callbacks?.onToolUpdate?.({ id: ctx.callId, name: tool.name, partialResult }),
    });
  } catch (err) {
    return { content: [{ type: 'text', text: errorMessage(err) }], isError: true };
  }
}

export class ManagedTurn {
  readonly turnId: string;
  readonly signal: AbortSignal;
  readonly callbacks: DriverTurnCallbacks;
  finalText = '';
  finalThinking = '';
  aborted = false;
  settled = false;
  private abortTimer?: ReturnType<typeof setTimeout>;
  private readonly onAbortHandler: () => void;
  private readonly resolveFn: (result: DriverTurnResult) => void;
  private readonly onSettled: () => void;

  constructor(opts: {
    turnId: string;
    signal: AbortSignal;
    callbacks: DriverTurnCallbacks;
    graceMs: number;
    onInterrupt: () => void;
    onGraceTimeout: () => void;
    onSettled: () => void;
    resolve: (result: DriverTurnResult) => void;
  }) {
    this.turnId = opts.turnId;
    this.signal = opts.signal;
    this.callbacks = opts.callbacks;
    this.resolveFn = opts.resolve;
    this.onSettled = opts.onSettled;
    this.onAbortHandler = () => {
      if (this.settled) return;
      this.aborted = true;
      opts.onInterrupt();
      this.abortTimer = setTimeout(() => {
        if (!this.settled) opts.onGraceTimeout();
      }, opts.graceMs);
      this.abortTimer.unref?.();
    };
    if (opts.signal.aborted) queueMicrotask(this.onAbortHandler);
    else opts.signal.addEventListener('abort', this.onAbortHandler, { once: true });
  }

  emitText(delta: string): void {
    this.finalText += delta;
    this.callbacks.onTextDelta(delta);
  }

  emitThinking(delta: string): void {
    this.finalThinking += delta;
    this.callbacks.onThinkingDelta(delta);
  }

  settle(opts: {
    finalText?: string;
    finalThinking?: string;
    usage?: DriverUsage;
    stopReason: NonNullable<DriverTurnResult['stopReason']>;
    errorMessage?: string;
    externalSession?: ExternalSessionRef;
  }): void {
    if (this.settled) return;
    this.settled = true;
    if (this.abortTimer) clearTimeout(this.abortTimer);
    this.abortTimer = undefined;
    this.signal.removeEventListener('abort', this.onAbortHandler);
    this.onSettled();
    this.resolveFn(
      buildTurnResult({
        finalText: opts.finalText ?? this.finalText,
        finalThinking: opts.finalThinking ?? this.finalThinking,
        usage: opts.usage,
        stopReason: opts.stopReason,
        errorMessage: opts.errorMessage,
        externalSession: opts.externalSession,
      }),
    );
  }
}
