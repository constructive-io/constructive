// Pluggable Agent Harness interface for standalone HostEngine.
//
// Keeps the daemon harness-neutral (embedded pi, Antigravity ACP, Claude Agent
// SDK, Codex app-server, generic ACP via `createDriverHostHarness`, plus a
// deterministic `ScriptedHarness` for unit, chaos, and Playwright E2E tests).

import type { HarnessId } from './contracts.js';
import type {
  ChatImageInput,
  ExternalSessionRef,
  PermissionMode,
  ThinkingLevel,
} from './contracts.js';
import type {
  AgentDriver,
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverSessionOptions,
  DriverTurnCallbacks,
  LoopbackMcpEndpoint,
  LoopbackMcpServer,
  LoopbackMcpTool,
  TranscriptHandoff,
} from './drivers/index.js';
import {
  createHeadlessMcpTools,
  HeadlessMcpRegistry,
  type HeadlessPlanEventHandler,
  type PreflightBinaryChecker,
} from './headless-mcp.js';
import type { HostApprovalDecision, HostApprovalRequest, HostModelInfo } from './types.js';

export interface HarnessTurnCallbacks {
  onThinkingDelta(delta: string): void;
  onTextDelta(delta: string): void;
  onToolStart(tool: { id: string; name: string; input: unknown }): void;
  onToolEnd(result: { id: string; output: unknown; isError?: boolean }): void;
  requestApproval(
    req: Omit<HostApprovalRequest, 'id' | 'chatId' | 'createdAt'>,
  ): Promise<HostApprovalDecision>;
  onContextUsage?(usage: { tokens: number; contextWindow: number; percent: number }): void;
  onExternalSessionRef?(ref: ExternalSessionRef): void;
}

export interface HarnessTurnInput {
  turnId: string;
  prompt: string;
  images?: ChatImageInput[];
  signal: AbortSignal;
  callbacks: HarnessTurnCallbacks;
}

export interface HarnessSession {
  readonly id: string;
  runTurn(
    input: HarnessTurnInput,
  ): Promise<{ finalText: string; finalThinking?: string; stopReason?: string }>;
  steer(text: string): void;
  setModel?(provider: string, id: string): Promise<void>;
  setThinkingLevel?(level: string): Promise<void>;
  setPermissionMode?(mode: PermissionMode): Promise<void>;
  getExternalSessionRef?(): ExternalSessionRef | undefined;
  /** True once the agent is gone; the next turn then needs a new session. */
  isClosed?(): boolean;
  dispose(): Promise<void>;
}

export interface HarnessCreateSessionOptions {
  chatId: string;
  cwd: string;
  model?: { provider: string; id: string };
  thinkingLevel?: string;
  permissionMode?: PermissionMode;
  resumeRef?: ExternalSessionRef;
  handoff?: TranscriptHandoff;
  mcpEndpoint?: LoopbackMcpEndpoint;
  systemPromptAppend?: string;
  onExternalSessionRef?: (ref: ExternalSessionRef) => void;
}

export interface HostHarness {
  readonly name: string;
  readonly harnessId?: HarnessId;
  /** Why the agent cannot run at all. Absent when it can. */
  readonly unavailable?: string;
  listModels(): Promise<HostModelInfo[]>;
  createSession(opts: HarnessCreateSessionOptions): Promise<HarnessSession>;
  dispose?(): Promise<void>;
}

/** Stands in for a harness that did not load, so the machine still serves files and git. */
export function createUnavailableHarness(name: string, reason: string): HostHarness {
  return {
    name,
    unavailable: reason,
    listModels: async () => [],
    createSession: async () => {
      throw new Error(reason);
    },
  };
}

export type ScriptedTurnHandler = (ctx: {
  chatId: string;
  cwd: string;
  turnId: string;
  prompt: string;
  images?: ChatImageInput[];
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  steered: string[];
  signal: AbortSignal;
  callbacks: HarnessTurnCallbacks;
}) => Promise<{ finalText: string; finalThinking?: string; stopReason?: string }>;

export interface DriverHostHarnessOptions {
  /** Host machine identifier stamped on emitted `ExternalSessionRef`. */
  hostMachineId?: string;
  /** Default permission mode passed to driver sessions. */
  permissionMode?: PermissionMode;
  /** Default system prompt appendix merged with per-session `systemPromptAppend`. */
  systemPromptAppend?: string;
  /** Extra directories the harness may read/access. */
  additionalDirs?: readonly string[];
  /** Extra paths blocked by Constructive PreToolUse guardrails. */
  hardDenyPaths?: readonly string[];
  /** Optional custom hook guard command invoked on PreToolUse. */
  hookGuardCommand?: string;
  /** Inherit user's own MCP servers / skills (opt-in; defaults to isolated). */
  inheritUserConfig?: boolean;
  /** Environment overrides forwarded to the driver. */
  env?: Record<string, string>;
  /** Optional caller-managed `LoopbackMcpServer` used when `createSession` has no `mcpEndpoint`. */
  mcpServer?: LoopbackMcpServer;
  /** Lazily create & own a `LoopbackMcpServer` when `createSession` has no `mcpEndpoint`. */
  enableHeadlessMcp?: boolean;
  /** Endpoint name advertised to drivers when registering MCP sessions (defaults to `'constructive'`). */
  mcpEndpointName?: string;
  /** Custom tool factory for per-session headless MCP tools. */
  createMcpTools?: (ctx: { chatId: string; cwd: string }) => readonly LoopbackMcpTool[];
  /** Plan event handler forwarded to default `createHeadlessMcpTools`. */
  onPlanEvent?: HeadlessPlanEventHandler;
  /** Optional preflight binary checker override (for deterministic tests). */
  checkBinary?: PreflightBinaryChecker;
  /** Also supply headless tools as `inProcessTools` (for drivers supporting SDK/dynamic tools). */
  passInProcessTools?: boolean;
}

const VALID_THINKING_LEVELS = new Set<string>([
  'off',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

function toThinkingLevel(level: string | undefined): ThinkingLevel | undefined {
  if (!level || !VALID_THINKING_LEVELS.has(level)) return undefined;
  return level as ThinkingLevel;
}

function mergeSystemPrompt(
  base: string | undefined,
  extra: string | undefined,
): string | undefined {
  const parts = [base?.trim(), extra?.trim()].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

function formatDriverApprovalMessage(req: DriverApprovalRequest): string {
  const parts: string[] = [];
  if (req.description?.trim()) {
    parts.push(req.description.trim());
  }
  if (req.questions && req.questions.length > 0) {
    for (const q of req.questions) {
      const options =
        q.options && q.options.length > 0 ? ` (${q.options.map((o) => o.label).join(', ')})` : '';
      parts.push(`${q.question}${options}`);
    }
  }
  if (parts.length > 0) return parts.join('\n');
  return req.title?.trim() || `Approve ${req.toolName}`;
}

function toDriverApprovalDecision(
  decision: HostApprovalDecision,
  aborted: boolean,
): DriverApprovalDecision {
  if (decision === 'allow') {
    return { approved: true, scope: 'once' };
  }
  if (decision === 'allow_always') {
    return { approved: true, scope: 'session' };
  }
  return {
    approved: false,
    reason: aborted ? 'interrupted' : 'denied',
    ...(aborted ? { stopped: true } : {}),
  };
}

/**
 * Bridge any `./drivers` `AgentDriver` (Antigravity ACP,
 * Claude Agent SDK, Codex app-server, or generic ACP) to the `HostHarness`
 * contract consumed by `HostEngine`.
 */
export function createDriverHostHarness(
  driver: AgentDriver,
  opts: DriverHostHarnessOptions = {},
): HostHarness {
  const shouldManageMcp = opts.mcpServer !== undefined || opts.enableHeadlessMcp === true;
  const mcpRegistry = shouldManageMcp
    ? new HeadlessMcpRegistry({
      server: opts.mcpServer,
      endpointName: opts.mcpEndpointName,
      createTools: opts.createMcpTools,
      onPlanEvent: opts.onPlanEvent,
      checkBinary: opts.checkBinary,
    })
    : undefined;

  return {
    name: driver.id,
    harnessId: driver.id,

    async listModels(): Promise<HostModelInfo[]> {
      const models = await driver.listModels();
      return models.map((m) => ({
        provider: m.provider,
        id: m.id,
        name: m.name,
        harness: m.harness ?? driver.id,
        harnessName: m.harnessName ?? driver.name,
        supportsImages: m.supportsImages,
        contextWindow: m.contextWindow,
      }));
    },

    async createSession(sessionOpts: HarnessCreateSessionOptions): Promise<HarnessSession> {
      let mcpEndpoint = sessionOpts.mcpEndpoint;
      let inProcessTools: readonly LoopbackMcpTool[] | undefined;
      let registeredMcpHere = false;

      if (!mcpEndpoint && mcpRegistry) {
        const reg = await mcpRegistry.registerChat(sessionOpts.chatId, sessionOpts.cwd);
        mcpEndpoint = reg.endpoint;
        registeredMcpHere = true;
        if (opts.passInProcessTools) {
          inProcessTools = reg.tools;
        }
      } else if (opts.passInProcessTools) {
        inProcessTools = opts.createMcpTools
          ? opts.createMcpTools({ chatId: sessionOpts.chatId, cwd: sessionOpts.cwd })
          : createHeadlessMcpTools({
            cwd: sessionOpts.cwd,
            chatId: sessionOpts.chatId,
            onPlanEvent: opts.onPlanEvent,
            checkBinary: opts.checkBinary,
          });
      }

      const thinkingLevel = toThinkingLevel(sessionOpts.thinkingLevel);
      const permissionMode = sessionOpts.permissionMode ?? opts.permissionMode;
      const systemPromptAppend = mergeSystemPrompt(
        opts.systemPromptAppend,
        sessionOpts.systemPromptAppend,
      );

      const driverSessionOpts: DriverSessionOptions = {
        chatId: sessionOpts.chatId,
        cwd: sessionOpts.cwd,
        ...(sessionOpts.model ? { model: sessionOpts.model } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
        ...(permissionMode ? { permissionMode } : {}),
        ...(sessionOpts.resumeRef ? { resumeRef: sessionOpts.resumeRef } : {}),
        ...(sessionOpts.handoff ? { handoff: sessionOpts.handoff } : {}),
        ...(systemPromptAppend ? { systemPromptAppend } : {}),
        ...(mcpEndpoint ? { mcpEndpoint } : {}),
        ...(inProcessTools ? { inProcessTools } : {}),
        ...(opts.inheritUserConfig !== undefined
          ? { inheritUserConfig: opts.inheritUserConfig }
          : {}),
        ...(opts.additionalDirs ? { additionalDirs: opts.additionalDirs } : {}),
        ...(opts.hardDenyPaths ? { hardDenyPaths: opts.hardDenyPaths } : {}),
        ...(opts.hookGuardCommand ? { hookGuardCommand: opts.hookGuardCommand } : {}),
        ...(opts.hostMachineId ? { hostMachineId: opts.hostMachineId } : {}),
        ...(opts.env ? { env: opts.env } : {}),
      };

      let driverSession;
      try {
        driverSession = await driver.createSession(driverSessionOpts);
      } catch (err) {
        if (registeredMcpHere) {
          mcpRegistry?.unregisterChat(sessionOpts.chatId);
        }
        throw err;
      }

      let lastEmittedRefKey: string | undefined;
      const emitExternalSessionRef = (
        ref: ExternalSessionRef | undefined,
        turnCb?: (ref: ExternalSessionRef) => void,
      ) => {
        if (!ref) return;
        const normalized: ExternalSessionRef = {
          ...ref,
          ...(ref.hostMachineId === undefined && opts.hostMachineId
            ? { hostMachineId: opts.hostMachineId }
            : {}),
        };
        const key = `${normalized.harness}:${normalized.sessionId}:${normalized.hostMachineId ?? ''}`;
        if (key === lastEmittedRefKey) return;
        lastEmittedRefKey = key;
        sessionOpts.onExternalSessionRef?.(normalized);
        turnCb?.(normalized);
      };

      emitExternalSessionRef(driverSession.getExternalSessionRef());

      return {
        id: driverSession.id || sessionOpts.chatId,

        async runTurn({ turnId, prompt, images, signal, callbacks }) {
          let reportedUsage = false;

          const driverCallbacks: DriverTurnCallbacks = {
            onThinkingDelta(delta) {
              callbacks.onThinkingDelta(delta);
            },
            onTextDelta(delta) {
              callbacks.onTextDelta(delta);
            },
            onToolStart(tool) {
              callbacks.onToolStart(tool);
            },
            onToolEnd(result) {
              callbacks.onToolEnd({
                id: result.id,
                output: result.output,
                ...(result.isError !== undefined ? { isError: result.isError } : {}),
              });
            },
            onContextUsage(usage) {
              reportedUsage = true;
              callbacks.onContextUsage?.(usage);
            },
            onSessionRef(ref) {
              emitExternalSessionRef(ref, callbacks.onExternalSessionRef);
            },
            async requestApproval(req) {
              const decision = await callbacks.requestApproval({
                ...(req.toolCallId ? { toolCallId: req.toolCallId } : {}),
                tool: req.toolName,
                title: req.title?.trim() || `Approve ${req.toolName}`,
                message: formatDriverApprovalMessage(req),
                ...(req.input !== undefined ? { input: req.input } : {}),
                ...(req.desktopOnly !== undefined ? { desktopOnly: req.desktopOnly } : {}),
              });
              return toDriverApprovalDecision(decision, signal.aborted);
            },
          };

          const result = await driverSession.runTurn({
            turnId,
            prompt,
            ...(images && images.length > 0 ? { images } : {}),
            signal,
            callbacks: driverCallbacks,
          });

          emitExternalSessionRef(
            result.externalSession ?? driverSession.getExternalSessionRef(),
            callbacks.onExternalSessionRef,
          );

          if (!reportedUsage) {
            const usage = driverSession.getContextUsage?.();
            if (usage) {
              callbacks.onContextUsage?.(usage);
            }
          }

          if (result.stopReason === 'error' && !signal.aborted) {
            throw new Error(result.errorMessage || 'Agent turn failed');
          }

          return {
            finalText: result.finalText,
            ...(result.finalThinking !== undefined ? { finalThinking: result.finalThinking } : {}),
            ...(result.stopReason !== undefined ? { stopReason: result.stopReason } : {}),
          };
        },

        steer(text: string) {
          void Promise.resolve(driverSession.steer(text)).catch(() => {});
        },

        async setModel(provider: string, id: string) {
          await driverSession.setModel?.(provider, id);
        },

        async setThinkingLevel(level: string) {
          const parsed = toThinkingLevel(level);
          if (parsed) {
            await driverSession.setThinkingLevel?.(parsed);
          }
        },

        async setPermissionMode(mode: PermissionMode) {
          await driverSession.setPermissionMode?.(mode);
        },

        getExternalSessionRef() {
          return driverSession.getExternalSessionRef();
        },

        isClosed() {
          return driverSession.isClosed?.() ?? false;
        },

        async dispose() {
          try {
            await driverSession.dispose();
          } finally {
            if (registeredMcpHere) {
              mcpRegistry?.unregisterChat(sessionOpts.chatId);
            }
          }
        },
      };
    },

    async dispose() {
      await mcpRegistry?.close();
      await driver.dispose?.();
    },
  };
}

/**
 * Deterministic in-process harness for tests, chaos verification, and local
 * smoke runs without requiring live LLM API keys. Preserves in-memory history
 * across cooperative interrupts and supports mid-turn steering and approvals.
 */
export function createScriptedHarness(
  handler?: ScriptedTurnHandler,
  models: HostModelInfo[] = [
    { provider: 'scripted', id: 'scripted-fast', name: 'Scripted Fast', reasoning: true },
    { provider: 'scripted', id: 'scripted-pro', name: 'Scripted Pro', reasoning: true },
  ],
): HostHarness {
  const defaultHandler: ScriptedTurnHandler = async ({ prompt, history, callbacks }) => {
    callbacks.onThinkingDelta(`Considering (${history.length} prior messages)...`);
    const reply = `Echo[${history.length}]: ${prompt}`;
    for (const chunk of reply.match(/.{1,12}/gs) ?? [reply]) {
      callbacks.onTextDelta(chunk);
    }
    return { finalText: reply, finalThinking: `Considering (${history.length} prior messages)...` };
  };

  return {
    name: 'scripted',
    async listModels() {
      return models;
    },
    async createSession({ chatId, cwd }) {
      const history: Array<{ role: 'user' | 'assistant'; text: string }> = [];
      const steeredQueue: string[] = [];
      return {
        id: chatId,
        async runTurn({ turnId, prompt, images, signal, callbacks }) {
          steeredQueue.length = 0;
          const run = handler ?? defaultHandler;
          const res = await run({
            chatId,
            cwd,
            turnId,
            prompt,
            ...(images ? { images } : {}),
            history: [...history],
            steered: steeredQueue,
            signal,
            callbacks,
          });
          if (!signal.aborted) {
            history.push({ role: 'user', text: prompt });
            history.push({ role: 'assistant', text: res.finalText });
          } else {
            history.push({ role: 'user', text: prompt });
            if (res.finalText) {
              history.push({ role: 'assistant', text: res.finalText });
            }
          }
          return res;
        },
        steer(text: string) {
          steeredQueue.push(text);
        },
        async dispose() {
          history.length = 0;
        },
      };
    },
  };
}
