// Unified standalone HostEngine implementing HostController.
//
// Single source of truth for headless `constructive-host` daemons and
// deterministic end-to-end / chaos test harnesses:
//  - Owns workspaces, chats, canonical transcript snapshots, live harness sessions
//  - Handles arbitrary multi-line UTF-8 prompts as ONE turn (never split on `\n`!)
//  - Streams live `text_delta` & `thinking_delta`, supports mid-turn `steer` and
//    cooperative `interrupt` (aborting just the turn without losing memory!)
//  - Persists external CLI `ExternalSessionRef` across restarts, passes `resumeRef`
//    on same-harness resume, and builds bounded `TranscriptHandoff` on mid-thread
//    harness switches
//  - Lazily hosts isolated per-chat headless loopback MCP tools for external harnesses
//  - Instant `<30ms` HoldLedger-hardened tool approvals via HostApprovalGate
//  - Decoupled async `BackgroundSyncMirror` hook (never blocks the hot path!)

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { HostApprovalGate } from './approval-gate.js';
import { backoffDelay } from './backoff.js';
import type {
  ChatImageInput,
  ExternalSessionRef,
  PermissionMode,
} from './contracts.js';
import {
  harnessFromProvider,
  type HarnessId,
  isExternalHarness,
  isHarnessId,
} from './contracts.js';
import {
  DEFAULT_PERMISSION_MODE,
  isPermissionMode,
} from './contracts.js';
import {
  buildTranscriptHandoff,
  type LoopbackMcpEndpoint,
  type LoopbackMcpServer,
  type LoopbackMcpTool,
  RunLogProjector,
  type TranscriptHandoff,
} from './drivers/index.js';
import { HostEventLog } from './event-log.js';
import type { HarnessSession, HostHarness } from './harness.js';
import {
  HeadlessMcpRegistry,
  type HeadlessPlanEventHandler,
  type PreflightBinaryChecker,
} from './headless-mcp.js';
import { assertPermissionMode } from './permission-mode.js';
import { classifyFailure, errorMessageOf, sleep } from './resilience.js';
import { numberTurns } from './run-log-entries.js';
import { settledToolStatus } from './tool-status.js';
import type {
  HostApprovalDecideResult,
  HostApprovalDecision,
  HostApprovalRequest,
  HostChatSnapshot,
  HostChatSummary,
  HostController,
  HostCreateChatInput,
  HostFacts,
  HostKind,
  HostMessage,
  HostModelInfo,
  HostOverview,
  HostToolCall,
  HostWorkspace,
  PromptInput,
} from './types.js';
import {
  gitWorks,
  runGit,
  workspaceGitCommit,
  workspaceGitDiff,
  workspaceGitLog,
  workspaceGitStage,
  workspaceGitStatus,
  workspaceGitUnstage,
  workspaceListDir,
  WorkspacePathError,
  workspaceReadFile,
  workspaceSearchFiles,
  workspaceWriteFile,
} from './workspace-ops.js';
import { gitCeiling, resolveInRoots } from './workspace-roots.js';

/**
 * Decoupled asynchronous mirror hook (e.g., background Postgres sync).
 * Runs strictly off the critical path: failures are caught/retried and NEVER
 * delay live prompts, streaming, approvals, or interrupts.
 */
export interface BackgroundSyncMirror {
  onSnapshotChanged(snapshot: HostChatSnapshot, workspace: HostWorkspace): Promise<void>;
  onChatDeleted?(chatId: string): Promise<void>;
}

export interface HostEngineOptions {
  hostId?: string;
  kind?: HostKind;
  version?: string;
  hostname?: string;
  /** What the modules around the engine add to the machine's capabilities. */
  extraCapabilities?: () => string[];
  /** Optional directory for durable WAL & state.json. Omit for pure in-memory mode. */
  stateDir?: string;
  harness: HostHarness;
  /** Optional additional harnesses keyed by HarnessId for live mid-thread switching. */
  harnesses?: Partial<Record<HarnessId, HostHarness>>;
  /** Optional dynamic harness resolver for live mid-thread switching. */
  resolveHarness?: (harness: HarnessId) => HostHarness | undefined;
  initialWorkspaces?: Array<{ id?: string; name?: string; cwd: string }>;
  /** The only folders workspaces may lie in; new ones are made in the first. Without it, anywhere. */
  workspaceRoots?: readonly string[];
  /** Explicit default permission mode override (e.g. CLI --yolo / --permission-mode or env). Overrides persisted state. */
  defaultPermissionMode?: PermissionMode;
  /** Fallback default permission mode when persisted state has none (e.g. config.json). Defaults to 'full'. */
  initialDefaultPermissionMode?: PermissionMode;
  /** Forgets the default permission mode in the persisted state. */
  dropSavedPermissionMode?: boolean;
  mirror?: BackgroundSyncMirror;
  /** Optional pre-created LoopbackMcpServer shared across external harness chats. */
  mcpServer?: LoopbackMcpServer;
  /**
   * Enable lazily-started headless loopback MCP tools for external harnesses.
   * Defaults to true when running an external harness (`isExternalHarness`), false otherwise.
   */
  enableHeadlessMcp?: boolean;
  /** Custom tool factory overriding default headless MCP tools (`createHeadlessMcpTools`). */
  createMcpTools?: (ctx: { chatId: string; cwd: string }) => readonly LoopbackMcpTool[];
  /** Plan tool observer forwarded to default headless MCP tools. */
  onPlanEvent?: HeadlessPlanEventHandler;
  /** Optional preflight binary checker override (for deterministic tests). */
  checkBinary?: PreflightBinaryChecker;
  /** Default system prompt appendix passed to harness sessions. */
  systemPromptAppend?: string;
  /** Optional character budget override for cross-harness transcript handoffs. */
  handoffMaxChars?: number;
  onFactsChanged?: (facts: HostFacts) => void;
  onActiveTurnsChanged?: (activeTurns: number) => void;
  /** Delay between attempts of a turn that failed on the network. Defaults to 1s doubling to 60s. */
  turnRetry?: { initialMs?: number; maxMs?: number };
  /** Called with the cause while any turn is waiting to retry, and with `undefined` once none is. */
  onTurnDegraded?: (detail: string | undefined) => void;
}

const CLONE_TIMEOUT_MS = 30 * 60_000;
const CLONE_URL = /^(?:(?:https|ssh):\/\/[^\s-]|\w[\w.-]*@[\w.-]+:)\S*$/;
// eslint-disable-next-line no-control-regex
const PROJECT_NAME = /^[^.\-/\\\x00-\x1f\x7f][^/\\\x00-\x1f\x7f]*$/;

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** The first run and two resumes. */
const MAX_TURN_RUNS = 3;

const CONTINUE_PROMPT =
  'The connection dropped while you were working. Continue from where you left off. Check what is already done first and do not repeat it.';

/** Restates the request: not every harness can restore the session it was made in. */
const continuePrompt = (prompt: string) => `${CONTINUE_PROMPT}\n\nThe request was:\n${prompt}`;

interface PendingTurn {
  turnId: string;
  prompt: string;
  clientMessageId?: string;
  images?: PromptInput['images'];
  /** Instructions added while it ran, repeated if the turn has to be sent again. */
  steers?: string[];
  /** Set once the prompt is in the transcript. */
  recorded?: boolean;
  /** Set once the turn ran a tool or streamed text, so it must be continued rather than replayed. */
  started?: boolean;
  /** How many host processes began it: one that takes the host down must not do so forever. */
  runs?: number;
}

/** Why the relay turned the machine away. */
type StopReason = 'revoked' | 'replaced';

type LocalChatSummary = Omit<HostChatSummary, 'harness' | 'externalSession'> & {
  harness?: HarnessId;
  externalSession?: ExternalSessionRef;
};

interface LiveHarnessSession {
  readonly harness: HarnessId | undefined;
  readonly session: HarnessSession;
}

/**
 * The one source for a chat's harness. `summary.harness` and
 * `summary.externalSession` are copied from here by `syncChatHarnessSummary()`.
 */
interface ChatHarnessState {
  /** Desired harness for future turns (mirrored to `summary.harness`). */
  desired?: HarnessId;
  /** Last harness that actually executed a turn (detects cross-harness handoff). */
  lastExecuted?: HarnessId;
  /** Native external session resume handle (always cleared on cross-harness switch). */
  externalSession?: ExternalSessionRef;
  /** Currently live in-memory session atomically paired with the harness that spawned it. */
  live?: LiveHarnessSession;
}

type ChatTitleSource = 'default' | 'user' | 'generated';

interface ChatRecord {
  summary: LocalChatSummary;
  titleSource: ChatTitleSource;
  harnessState: ChatHarnessState;
  messages: HostMessage[];
  tools: HostToolCall[];
  activeTurnId: string | null;
  /** What the running turn has written so far. The pieces themselves are sent only once. */
  answer: { id: string; text: string; thinking: string } | null;
  abortController: AbortController | null;
  contextUsage: { tokens: number; contextWindow: number; percent: number } | null;
  queue: Promise<void>;
  /** The running turn and those queued behind it, until each one ends. */
  pendingTurns: PendingTurn[];
  /** How many of `messages` and `tools` came before content sync was last switched on. */
  privateUntil?: { messages: number; tools: number };
}

/** Some agents use the ids of their tool calls again in each turn. */
const lastTool = ({ tools }: ChatRecord, id: string): HostToolCall | undefined =>
  [...tools].reverse().find((tool) => tool.id === id);

function isChatTitleSource(value: unknown): value is ChatTitleSource {
  return value === 'default' || value === 'user' || value === 'generated';
}

function resolveHarnessId(harness: HostHarness): HarnessId | undefined {
  if (harness.harnessId) return harness.harnessId;
  if (isHarnessId(harness.name)) return harness.name;
  return undefined;
}

function normalizeToolArguments(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return { ...(input as Record<string, unknown>) };
  }
  if (input === undefined) return {};
  return { value: input };
}

type HandoffTimelineItem = { turn: number; ts: number; seq: number } & (
  | { kind: 'user'; order: 0; message: HostMessage }
  | { kind: 'tool_call'; order: 1; tool: HostToolCall }
  | { kind: 'tool_result'; order: 2; tool: HostToolCall }
  | { kind: 'assistant'; order: 3; message: HostMessage }
);

/**
 * Build a bounded cross-harness `TranscriptHandoff` from `HostEngine`'s
 * persisted `messages` and `tools` via `RunLogProjector` + `buildTranscriptHandoff`.
 */
export function buildHostTranscriptHandoff(
  messages: readonly HostMessage[],
  tools: readonly HostToolCall[],
  fromHarness: HarnessId,
  opts: { maxChars?: number; contextWindow?: number } = {},
): TranscriptHandoff | undefined {
  if (messages.length === 0 && tools.length === 0) return undefined;

  const projector = new RunLogProjector();
  const timeline: HandoffTimelineItem[] = [];
  let seq = 0;

  const turns = numberTurns(messages);

  for (const [i, msg] of messages.entries()) {
    const turn = turns.ofMessage[i];
    if (msg.role === 'user') {
      timeline.push({ kind: 'user', turn, ts: msg.at, order: 0, seq: seq++, message: msg });
    } else if (msg.role === 'assistant') {
      timeline.push({ kind: 'assistant', turn, ts: msg.at, order: 3, seq: seq++, message: msg });
    }
  }

  for (const tool of tools) {
    const turn = turns.ofTool(tool);
    timeline.push({ kind: 'tool_call', turn, ts: tool.startedAt, order: 1, seq: seq++, tool });
    if (tool.endedAt !== undefined || tool.output !== undefined) {
      timeline.push({
        kind: 'tool_result',
        turn,
        ts: tool.endedAt ?? tool.startedAt,
        order: 2,
        seq: seq++,
        tool,
      });
    }
  }

  timeline.sort((a, b) => a.turn - b.turn || a.ts - b.ts || a.order - b.order || a.seq - b.seq);

  for (const item of timeline) {
    if (item.kind === 'user') {
      projector.recordUserPrompt(item.message.text, undefined, item.message.at);
    } else if (item.kind === 'tool_call') {
      projector.recordAssistantTurn({
        toolCalls: [
          {
            id: item.tool.id,
            name: item.tool.name,
            arguments: normalizeToolArguments(item.tool.input),
          },
        ],
        stopReason: 'toolUse',
        timestamp: item.tool.startedAt,
      });
    } else if (item.kind === 'tool_result') {
      projector.recordToolResult({
        toolCallId: item.tool.id,
        toolName: item.tool.name,
        output: item.tool.output,
        isError: Boolean(
          item.tool.isError ||
            item.tool.status === 'error' ||
            item.tool.status === 'denied' ||
            item.tool.status === 'aborted',
        ),
        timestamp: item.tool.endedAt ?? item.tool.startedAt,
      });
    } else if (item.kind === 'assistant') {
      projector.recordAssistantTurn({
        ...(item.message.text ? { text: item.message.text } : {}),
        ...(item.message.thinking ? { thinking: item.message.thinking } : {}),
        stopReason: item.message.interrupted ? 'aborted' : 'stop',
        timestamp: item.message.at,
      });
    }
  }

  const handoff = buildTranscriptHandoff(projector.getEntries(), {
    fromHarness,
    ...opts,
  });
  if (!handoff.summaryText && handoff.messages.length === 0) {
    return undefined;
  }
  return handoff;
}

export class HostEngine implements HostController {
  readonly hostId: string;
  readonly events: HostEventLog;
  readonly approvals: HostApprovalGate;

  private readonly kind: HostKind;
  private readonly version: string;
  private readonly hostname: string;
  private readonly stateDir?: string;
  private readonly harness: HostHarness;
  private readonly extraHarnesses = new Map<HarnessId, HostHarness>();
  private readonly resolveHarnessOpt?: (harness: HarnessId) => HostHarness | undefined;
  private readonly mirror?: BackgroundSyncMirror;
  private readonly mcpRegistry?: HeadlessMcpRegistry;
  private readonly explicitEnableMcp?: boolean;
  private readonly hasCallerMcpServer: boolean;
  private readonly systemPromptAppend?: string;
  private readonly handoffMaxChars?: number;
  private readonly onFactsChanged?: (facts: HostFacts) => void;
  private readonly onActiveTurnsChanged?: (activeTurns: number) => void;

  private readonly workspaceRoots?: readonly string[];
  private readonly gitEnv?: Record<string, string>;
  private readonly workspaces = new Map<string, HostWorkspace>();
  private readonly chats = new Map<string, ChatRecord>();
  private persistedDefaultPermissionMode?: PermissionMode;
  private defaultPermissionMode: PermissionMode = DEFAULT_PERMISSION_MODE;
  private activeTurns = 0;
  private disposed = false;
  /** Set while the machine may not work. On disk, so a restart does not forget it. */
  private stopped?: { reason: StopReason; at: number };
  /** Aborted by `stopWork()`, then replaced for whatever comes after it. */
  private work = new AbortController();
  /** Turns the previous process did not finish, held until `resumeWork()`. */
  private owedTurns: Array<{ chatId: string; turn: PendingTurn }> = [];
  private readonly turnRetry?: HostEngineOptions['turnRetry'];
  private readonly onTurnDegraded?: (detail: string | undefined) => void;
  /** Chats whose turn is between attempts, with no harness turn to steer. */
  private readonly backingOff = new Set<string>();

  private readonly extraCapabilities?: () => string[];
  private hasGit?: Promise<boolean>;

  constructor(options: HostEngineOptions) {
    this.extraCapabilities = options.extraCapabilities;
    this.workspaceRoots = options.workspaceRoots;
    this.gitEnv = options.workspaceRoots && gitCeiling(options.workspaceRoots);
    this.hostId = options.hostId ?? `host-${crypto.randomUUID()}`;
    this.kind = options.kind ?? 'headless';
    this.version = options.version ?? 'unknown';
    this.hostname = options.hostname ?? os.hostname();
    this.stateDir = options.stateDir;
    this.harness = options.harness;
    this.resolveHarnessOpt = options.resolveHarness;
    this.mirror = options.mirror;
    this.explicitEnableMcp = options.enableHeadlessMcp;
    this.hasCallerMcpServer = options.mcpServer !== undefined;
    this.systemPromptAppend = options.systemPromptAppend;
    this.handoffMaxChars = options.handoffMaxChars;
    this.onFactsChanged = options.onFactsChanged;
    this.onActiveTurnsChanged = options.onActiveTurnsChanged;
    this.turnRetry = options.turnRetry;
    this.onTurnDegraded = options.onTurnDegraded;

    if (options.initialDefaultPermissionMode !== undefined) {
      assertPermissionMode(options.initialDefaultPermissionMode);
    }
    if (options.defaultPermissionMode !== undefined) {
      assertPermissionMode(options.defaultPermissionMode);
    }

    const primaryId = resolveHarnessId(options.harness);
    if (primaryId) {
      this.extraHarnesses.set(primaryId, options.harness);
    }
    if (options.harnesses) {
      for (const [id, candidate] of Object.entries(options.harnesses)) {
        if (candidate && isHarnessId(id)) {
          this.extraHarnesses.set(id, candidate);
        }
      }
    }

    if (options.enableHeadlessMcp !== false) {
      this.mcpRegistry = new HeadlessMcpRegistry({
        server: options.mcpServer,
        createTools: options.createMcpTools,
        onPlanEvent: options.onPlanEvent,
        checkBinary: options.checkBinary,
      });
    }

    this.events = new HostEventLog({
      walPath: options.stateDir ? path.join(options.stateDir, 'events.jsonl') : undefined,
    });
    this.approvals = new HostApprovalGate(this.events);

    if (this.stateDir) {
      this.loadState();
    }
    if (options.dropSavedPermissionMode) this.persistedDefaultPermissionMode = undefined;
    this.defaultPermissionMode =
      options.defaultPermissionMode ??
      this.persistedDefaultPermissionMode ??
      options.initialDefaultPermissionMode ??
      DEFAULT_PERMISSION_MODE;

    let stateDirty = options.dropSavedPermissionMode ?? false;
    if (options.initialWorkspaces) {
      for (const ws of options.initialWorkspaces) {
        const resolvedCwd = path.resolve(ws.cwd);
        if (![...this.workspaces.values()].some((w) => w.cwd === resolvedCwd)) {
          const now = Date.now();
          const record: HostWorkspace = {
            id: ws.id ?? `ws-${crypto.randomUUID()}`,
            name: ws.name?.trim() || path.basename(resolvedCwd) || resolvedCwd,
            cwd: resolvedCwd,
            createdAt: now,
            updatedAt: now,
          };
          this.workspaces.set(record.id, record);
          stateDirty = true;
        }
      }
    }
    if (stateDirty) {
      this.saveState();
    }
    // Writes the mirror still owed when the process stopped; it skips what already landed.
    for (const chatId of this.chats.keys()) this.scheduleMirror(chatId);
  }

  /**
   * Ends every running, queued and owed turn and refuses new ones until
   * `resumeWork()`, also across a restart. Resolves once the live agents are gone.
   */
  async stopWork(reason: StopReason): Promise<void> {
    if (this.stopped?.reason === reason) return;
    // Queued only to end below with the rest, so clients see how they ended.
    this.queueOwedTurns();
    this.stopped = { reason, at: Date.now() };
    this.work.abort();
    this.work = new AbortController();
    for (const [chatId, record] of this.chats) {
      record.pendingTurns = [];
      record.abortController?.abort();
      this.approvals.denyForChat(chatId, reason);
    }
    const gone = Promise.all(
      [...this.chats].map(([chatId, record]) => this.disposeLiveSession(chatId, record)),
    );
    this.saveState();
    await gone;
  }

  /**
   * Lets the machine work again. The first call also continues the turns the
   * previous process left, so they never run before the relay accepted the machine.
   */
  resumeWork(): void {
    if (this.stopped) {
      this.stopped = undefined;
      this.saveState();
    }
    this.queueOwedTurns();
  }

  private queueOwedTurns(): void {
    const owed = this.owedTurns;
    this.owedTurns = [];
    for (const { chatId, turn } of owed) {
      void this.prompt(
        chatId,
        { text: turn.prompt, clientMessageId: turn.clientMessageId, images: turn.images },
        turn,
      ).catch(() => {});
    }
  }

  private setTurnRetrying(record: ChatRecord, detail: string | undefined): void {
    if (record.summary.retrying === detail) return;
    record.summary.retrying = detail;
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.onTurnDegraded?.(
      detail ?? [...this.chats.values()].find((c) => c.summary.retrying)?.summary.retrying,
    );
  }

  /** Inspect the lazily-started loopback MCP server (undefined until an external chat starts). */
  getMcpServer(): LoopbackMcpServer | undefined {
    return this.mcpRegistry?.getServer();
  }

  /** Inspect the active per-chat loopback MCP endpoint, if registered. */
  getMcpEndpoint(chatId: string): LoopbackMcpEndpoint | undefined {
    return this.mcpRegistry?.getEndpoint(chatId);
  }

  private resolveHarnessById(id: HarnessId | undefined): HostHarness | undefined {
    if (!id) return undefined;
    const direct = this.extraHarnesses.get(id);
    if (direct) return direct;
    const resolved = this.resolveHarnessOpt?.(id);
    if (resolved) {
      this.extraHarnesses.set(id, resolved);
      return resolved;
    }
    return undefined;
  }

  private syncChatHarnessSummary(record: ChatRecord): void {
    const { desired, externalSession } = record.harnessState;
    if (desired !== undefined) {
      record.summary.harness = desired;
    } else {
      delete record.summary.harness;
    }
    if (externalSession !== undefined) {
      record.summary.externalSession = externalSession;
    } else {
      delete record.summary.externalSession;
    }
  }

  private async disposeLiveSession(chatId: string, record: ChatRecord): Promise<void> {
    const live = record.harnessState.live;
    if (!live) return;
    record.harnessState.live = undefined;
    // First, or it could take the endpoint of the session that comes next.
    this.mcpRegistry?.unregisterChat(chatId);
    await live.session.dispose().catch(() => {});
  }

  private resolveChatHarness(record: ChatRecord): {
    harness: HostHarness;
    harnessId: HarnessId | undefined;
  } {
    const desired = record.harnessState.desired;
    if (desired) {
      const matched = this.resolveHarnessById(desired);
      if (matched) {
        return { harness: matched, harnessId: resolveHarnessId(matched) ?? desired };
      }
    }
    return { harness: this.harness, harnessId: resolveHarnessId(this.harness) };
  }

  private stateFilePath(): string | undefined {
    return this.stateDir ? path.join(this.stateDir, 'host-state.json') : undefined;
  }

  private loadState(): void {
    const file = this.stateFilePath();
    if (!file || !fs.existsSync(file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        defaultPermissionMode?: unknown;
        stopped?: { reason: StopReason; at: number };
        workspaces?: HostWorkspace[];
        chats?: Array<{
          summary: LocalChatSummary;
          titleSource?: unknown;
          lastExecutedHarness?: unknown;
          messages: HostMessage[];
          tools: HostToolCall[];
          pendingTurns?: PendingTurn[];
          privateUntil?: ChatRecord['privateUntil'];
        }>;
      };
      if (isPermissionMode(raw.defaultPermissionMode)) {
        this.persistedDefaultPermissionMode = raw.defaultPermissionMode;
      }
      this.stopped = raw.stopped;
      for (const w of raw.workspaces ?? []) {
        this.workspaces.set(w.id, w);
      }
      for (const c of raw.chats ?? []) {
        const { permissionMode, ...restSummary } = c.summary;
        delete restSummary.retrying;
        const rawExternalSession = c.summary.externalSession;
        const desired = c.summary.harness ?? rawExternalSession?.harness;
        const messages = c.messages ?? [];
        const tools = (c.tools ?? []).map((t) =>
          t.endedAt === undefined
            ? { ...t, status: 'aborted' as const, endedAt: t.startedAt }
            : t,
        );
        const persistedLastExecuted = isHarnessId(c.lastExecutedHarness)
          ? c.lastExecutedHarness
          : undefined;
        const lastExecuted =
          persistedLastExecuted ??
          rawExternalSession?.harness ??
          (messages.length > 0 || tools.length > 0 ? c.summary.harness : undefined);
        const externalSession =
          rawExternalSession && (!desired || rawExternalSession.harness === desired)
            ? rawExternalSession
            : undefined;
        const titleSource: ChatTitleSource = isChatTitleSource(c.titleSource)
          ? c.titleSource
          : c.summary.title === 'New chat' && messages.length === 0
            ? 'default'
            : 'user';
        const record: ChatRecord = {
          summary: {
            ...restSummary,
            status: 'idle',
            ...(isPermissionMode(permissionMode) ? { permissionMode } : {}),
          },
          titleSource,
          harnessState: {
            ...(desired ? { desired } : {}),
            ...(lastExecuted ? { lastExecuted } : {}),
            ...(externalSession ? { externalSession } : {}),
          },
          messages,
          tools,
          activeTurnId: null,
          answer: null,
          abortController: null,
          contextUsage: null,
          queue: Promise.resolve(),
          pendingTurns: c.pendingTurns ?? [],
          ...(c.privateUntil ? { privateUntil: c.privateUntil } : {}),
        };
        this.syncChatHarnessSummary(record);
        this.chats.set(c.summary.id, record);
        for (const turn of record.pendingTurns) {
          this.owedTurns.push({ chatId: c.summary.id, turn });
        }
      }
    } catch (err) {
      // Boot without it, but keep the bytes: the next save would overwrite them.
      const kept = `${file}.corrupt-${Date.now()}`;
      fs.renameSync(file, kept);
      console.error(
        `[host-engine] cannot load ${file} (${err instanceof Error ? err.message : String(err)}); moved to ${kept}`,
      );
    }
  }

  private saveState(): void {
    const file = this.stateFilePath();
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const payload = {
      ...(this.persistedDefaultPermissionMode
        ? { defaultPermissionMode: this.persistedDefaultPermissionMode }
        : {}),
      ...(this.stopped ? { stopped: this.stopped } : {}),
      workspaces: [...this.workspaces.values()],
      chats: [...this.chats.values()].map((c) => ({
        summary: c.summary,
        titleSource: c.titleSource,
        ...(c.harnessState.lastExecuted
          ? { lastExecutedHarness: c.harnessState.lastExecuted }
          : {}),
        messages: c.messages,
        tools: c.tools,
        ...(c.pendingTurns.length > 0 ? { pendingTurns: c.pendingTurns } : {}),
        ...(c.privateUntil ? { privateUntil: c.privateUntil } : {}),
      })),
    };
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  private notifyFacts(): void {
    if (!this.onFactsChanged) return;
    void this.getFacts().then((f) => this.onFactsChanged?.(f));
  }

  private setActiveTurnDelta(delta: number): void {
    this.activeTurns = Math.max(0, this.activeTurns + delta);
    this.onActiveTurnsChanged?.(this.activeTurns);
  }

  private scheduleMirror(chatId: string): void {
    if (!this.mirror) return;
    const record = this.chats.get(chatId);
    if (!record) return;
    const ws = this.workspaces.get(record.summary.workspaceId);
    if (!ws) return;
    // Strictly fire-and-forget: Postgres outages never stall live turns.
    void this.mirror.onSnapshotChanged(this.buildMirrorSnapshot(record), ws).catch(() => {});
  }

  /** Without what was said and done while content sync was off, so the mirror cannot send it. */
  private buildMirrorSnapshot(record: ChatRecord): HostChatSnapshot {
    const snapshot = this.buildSnapshot(record);
    if (record.summary.contentSync === false) return { ...snapshot, messages: [], tools: [] };
    const { messages, tools } = record.privateUntil ?? { messages: 0, tools: 0 };
    return {
      ...snapshot,
      messages: snapshot.messages.slice(messages),
      tools: snapshot.tools.slice(tools),
    };
  }

  private buildSnapshot(record: ChatRecord): HostChatSnapshot {
    return {
      chat: {
        ...record.summary,
        ...(record.summary.externalSession
          ? { externalSession: { ...record.summary.externalSession } }
          : {}),
      },
      messages: record.messages.map((m) => ({ ...m })),
      tools: record.tools.map((t) => ({ ...t })),
      pendingApprovals: this.approvals.list(record.summary.id),
      activeTurnId: record.activeTurnId,
      lastSeq: this.events.lastSeq(),
      contextUsage: record.contextUsage,
    };
  }

  private requireWorkspace(workspaceId: string): HostWorkspace {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) {
      throw Object.assign(new Error(`workspace '${workspaceId}' not found`), { status: 404 });
    }
    // Checked at every use: a folder can become a link to somewhere else.
    return this.workspaceRoots
      ? { ...ws, cwd: resolveInRoots(this.workspaceRoots, ws.cwd) }
      : ws;
  }

  /** Leaves out those outside the roots. They stay on disk with their chats, for when the root is back. */
  private allowedWorkspaces(): HostWorkspace[] {
    return [...this.workspaces.values()].filter(({ id }) => {
      try {
        this.requireWorkspace(id);
        return true;
      } catch (err) {
        return !(err instanceof WorkspacePathError);
      }
    });
  }

  private requireNotStopped(): void {
    if (!this.stopped) return;
    throw Object.assign(
      new Error(`this machine was ${this.stopped.reason} and takes no work until it is accepted again`),
      { status: 409 },
    );
  }

  private requireAgent(harness: HostHarness): void {
    if (harness.unavailable) {
      throw Object.assign(new Error(harness.unavailable), { status: 503 });
    }
  }

  private requireChat(chatId: string): ChatRecord {
    const chat = this.chats.get(chatId);
    if (!chat) {
      throw Object.assign(new Error(`chat '${chatId}' not found`), { status: 404 });
    }
    return chat;
  }

  async getFacts(): Promise<HostFacts> {
    this.hasGit ??= gitWorks();
    const agent = [this.harness, ...this.extraHarnesses.values()].some((h) => !h.unavailable);
    const capabilities = [
      'fs',
      'replay',
      ...((await this.hasGit) ? ['git'] : []),
      ...(agent ? ['agent', 'approvals', 'steer', 'interrupt'] : []),
      ...(this.extraCapabilities?.() ?? []),
    ];
    return {
      hostname: this.hostname,
      platform: process.platform,
      arch: process.arch,
      version: this.version,
      kind: this.kind,
      workspaces: this.allowedWorkspaces().map((w) => ({
        id: w.id,
        name: w.name,
        cwd: w.cwd,
      })),
      capabilities,
    };
  }

  async getOverview(): Promise<HostOverview> {
    return {
      hostId: this.hostId,
      facts: await this.getFacts(),
      workspaces: await this.listWorkspaces(),
      chats: await this.listChats(),
      pendingApprovals: this.approvals.list(),
      lastSeq: this.events.lastSeq(),
      activeTurns: this.activeTurns,
      defaultPermissionMode: this.defaultPermissionMode,
    };
  }

  async listWorkspaces(): Promise<HostWorkspace[]> {
    return this.allowedWorkspaces().sort((a, b) => a.name.localeCompare(b.name));
  }

  async addWorkspace(input: { name?: string; cwd: string }): Promise<HostWorkspace> {
    const cwd = this.workspaceRoots
      ? resolveInRoots(this.workspaceRoots, input.cwd)
      : path.resolve(input.cwd);
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
      throw Object.assign(new Error(`directory does not exist: ${cwd}`), { status: 400 });
    }
    const existing = [...this.workspaces.values()].find((w) => w.cwd === cwd);
    if (existing) return existing;
    const now = Date.now();
    const ws: HostWorkspace = {
      id: `ws-${crypto.randomUUID()}`,
      name: input.name?.trim() || path.basename(cwd) || cwd,
      cwd,
      createdAt: now,
      updatedAt: now,
    };
    this.workspaces.set(ws.id, ws);
    this.saveState();
    this.events.append({ kind: 'workspaces_changed' });
    this.notifyFacts();
    return ws;
  }

  async createWorkspace(input: { name: string }): Promise<HostWorkspace> {
    const dir = this.newProjectDir(input.name);
    fs.mkdirSync(dir);
    return this.addWorkspace({ cwd: dir });
  }

  /** Resolves once the clone is complete. It ends early when the machine is stopped. */
  async cloneWorkspace(input: { url: string; name?: string }): Promise<HostWorkspace> {
    this.requireNotStopped();
    const url = input.url.trim();
    if (!CLONE_URL.test(url)) {
      throw Object.assign(new Error('url must be https://, ssh:// or user@host:path'), { status: 400 });
    }
    const repo = url.replace(/\/+$/, '').split(/[/:]/).pop()!.replace(/\.git$/i, '');
    const dir = this.newProjectDir(input.name ?? repo);
    await runGit(path.dirname(dir), ['clone', '--quiet', '--', url, dir], {
      env: {
        GIT_ALLOW_PROTOCOL: 'https:ssh',
        // Nobody is there to answer a question of ssh.
        GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -oBatchMode=yes',
      },
      signal: this.work.signal,
      timeout: CLONE_TIMEOUT_MS,
    });
    return this.addWorkspace({ cwd: dir });
  }

  private newProjectDir(name: string): string {
    const root = this.workspaceRoots?.[0];
    if (!root) throw Object.assign(new Error('this host has no workspace root'), { status: 404 });
    const clean = name.trim();
    if (!PROJECT_NAME.test(clean) || Buffer.byteLength(clean) > 255) {
      throw Object.assign(
        new Error('name must be one folder name of at most 255 bytes that does not start with . or -'),
        { status: 400 },
      );
    }
    fs.mkdirSync(root, { recursive: true });
    const dir = path.join(root, clean);
    if (fs.existsSync(dir)) {
      throw Object.assign(new Error(`'${clean}' already exists`), { status: 409 });
    }
    return dir;
  }

  async removeWorkspace(id: string): Promise<boolean> {
    const existed = this.workspaces.delete(id);
    if (existed) {
      this.saveState();
      this.events.append({ kind: 'workspaces_changed' });
      this.notifyFacts();
    }
    return existed;
  }

  async listChats(workspaceId?: string): Promise<HostChatSummary[]> {
    const all = [...this.chats.values()].map((c) => ({ ...c.summary }));
    const filtered = workspaceId ? all.filter((c) => c.workspaceId === workspaceId) : all;
    return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async createChat(input: HostCreateChatInput & { harness?: HarnessId }): Promise<HostChatSummary> {
    this.requireWorkspace(input.workspaceId);
    if (input.id !== undefined && !UUID.test(input.id)) {
      throw Object.assign(new Error('id must be a uuid'), { status: 400 });
    }
    const id = input.id?.toLowerCase() ?? crypto.randomUUID();
    const existing = this.chats.get(id);
    if (existing) {
      if (existing.summary.workspaceId !== input.workspaceId) {
        throw Object.assign(new Error('this chat is in another workspace'), { status: 409 });
      }
      if (input.contentSync === false) return this.setChatContentSync(id, false);
      return { ...existing.summary };
    }
    if (input.permissionMode !== undefined) {
      assertPermissionMode(input.permissionMode);
    }
    const now = Date.now();
    const initialHarness = input.harness ?? resolveHarnessId(this.harness);
    this.requireAgent(this.resolveHarnessById(initialHarness) ?? this.harness);
    const explicitTitle = input.title?.trim();
    const titleSource: ChatTitleSource = explicitTitle ? 'user' : 'default';
    const summary: LocalChatSummary = {
      id,
      workspaceId: input.workspaceId,
      title: explicitTitle || 'New chat',
      status: 'idle',
      createdAt: now,
      updatedAt: now,
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      ...(initialHarness ? { harness: initialHarness } : {}),
      ...(input.contentSync === false ? { contentSync: false as const } : {}),
    };
    const record: ChatRecord = {
      summary,
      titleSource,
      harnessState: {
        ...(initialHarness ? { desired: initialHarness } : {}),
      },
      messages: [],
      tools: [],
      activeTurnId: null,
      answer: null,
      abortController: null,
      contextUsage: null,
      queue: Promise.resolve(),
      pendingTurns: [],
    };
    this.syncChatHarnessSummary(record);
    this.chats.set(summary.id, record);
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...summary } });
    this.scheduleMirror(summary.id);
    return { ...summary };
  }

  async renameChat(chatId: string, title: string): Promise<HostChatSummary | null> {
    const record = this.chats.get(chatId);
    if (!record) return null;
    const trimmed = title.trim();
    if (trimmed) {
      record.summary.title = trimmed;
      record.titleSource = 'user';
    }
    record.summary.updatedAt = Date.now();
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.scheduleMirror(chatId);
    return { ...record.summary };
  }

  async deleteChat(chatId: string): Promise<boolean> {
    const record = this.chats.get(chatId);
    if (!record) return false;
    record.abortController?.abort();
    this.approvals.denyForChat(chatId, 'deleted');
    await this.disposeLiveSession(chatId, record);
    this.mcpRegistry?.unregisterChat(chatId);
    this.chats.delete(chatId);
    this.saveState();
    this.events.append({ kind: 'chat_deleted', chatId });
    if (this.mirror?.onChatDeleted) {
      void this.mirror.onChatDeleted(chatId).catch(() => {});
    }
    return true;
  }

  async getChatSnapshot(chatId: string): Promise<HostChatSnapshot | null> {
    const record = this.chats.get(chatId);
    if (!record) return null;
    const { answer } = record;
    return {
      ...this.buildSnapshot(record),
      now: Date.now(),
      ...(answer?.text || answer?.thinking ? { streamingMessage: { ...answer } } : {}),
    };
  }

  /** Switch the harness assigned to a chat mid-thread (triggers bounded handoff on next turn). */
  async setHarness(chatId: string, harness: HarnessId): Promise<HostChatSummary> {
    const record = this.requireChat(chatId);
    const prevHarness = record.harnessState.desired;
    const prevExternalSession = record.harnessState.externalSession;
    record.harnessState.desired = harness;
    if (record.harnessState.externalSession?.harness !== harness) {
      record.harnessState.externalSession = undefined;
    }
    this.syncChatHarnessSummary(record);
    record.summary.updatedAt = Date.now();
    if (
      record.harnessState.live &&
      record.harnessState.live.harness &&
      record.harnessState.live.harness !== harness &&
      !record.activeTurnId
    ) {
      await this.disposeLiveSession(chatId, record);
    }
    if (prevHarness !== harness || prevExternalSession !== record.harnessState.externalSession) {
      this.saveState();
      this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
      this.scheduleMirror(chatId);
    }
    return { ...record.summary };
  }

  async prompt(
    chatId: string,
    input: PromptInput,
    resumed?: PendingTurn,
  ): Promise<{ turnId: string; steered: boolean }> {
    this.requireNotStopped();
    const record = this.requireChat(chatId);
    this.requireWorkspace(record.summary.workspaceId);
    this.requireAgent(this.resolveChatHarness(record).harness);
    const text = input.text ?? '';
    const clientMessageId = input.clientMessageId?.trim() || undefined;
    if (!text.trim() && !(input.images && input.images.length > 0)) {
      throw Object.assign(new Error('prompt text or attachment is required'), { status: 400 });
    }

    if (!record.summary.permissionMode) {
      record.summary.permissionMode = this.defaultPermissionMode;
      this.saveState();
    }

    // If a turn is running and caller asks to steer, inject directly into live session!
    const backingOff = this.backingOff.has(chatId);
    if (
      record.activeTurnId &&
      input.whenBusy === 'steer' &&
      (record.harnessState.live || backingOff)
    ) {
      const steeredMsg: HostMessage = {
        id: `msg-${crypto.randomUUID()}`,
        ...(clientMessageId ? { clientMessageId } : {}),
        role: 'user',
        text,
        steered: true,
        at: Date.now(),
      };
      record.messages.push(steeredMsg);
      record.summary.updatedAt = steeredMsg.at;
      record.summary.lastMessagePreview = text.slice(0, 120);
      const running = record.pendingTurns.find((p) => p.turnId === record.activeTurnId);
      if (running) (running.steers ??= []).push(text);
      if (!backingOff) record.harnessState.live!.session.steer(text);
      this.events.append({
        kind: 'steered',
        chatId,
        turnId: record.activeTurnId,
        message: steeredMsg,
      });
      this.saveState();
      this.scheduleMirror(chatId);
      return { turnId: record.activeTurnId, steered: true };
    }

    const turnId = resumed?.turnId ?? `turn-${crypto.randomUUID()}`;
    const turnImages: ChatImageInput[] | undefined = input.images?.length
      ? input.images.map((i) => ({ data: i.base64, mimeType: i.mimeType }))
      : undefined;
    const userMsg: HostMessage = {
      id: `msg-${crypto.randomUUID()}`,
      ...(clientMessageId ? { clientMessageId } : {}),
      role: 'user',
      text,
      at: Date.now(),
      ...(input.images?.length
        ? {
          attachments: input.images.map((i) => ({
            name: i.name,
            mimeType: i.mimeType,
            size: Buffer.byteLength(i.base64, 'base64'),
          })),
        }
        : {}),
    };

    // Saved as soon as it is accepted, so a queued prompt survives a restart.
    const pending: PendingTurn = resumed ?? {
      turnId,
      prompt: text,
      ...(clientMessageId ? { clientMessageId } : {}),
      ...(input.images?.length ? { images: input.images } : {}),
    };
    if (!resumed) {
      record.pendingTurns.push(pending);
      this.saveState();
    }

    const { signal: work } = this.work;
    const run = async (): Promise<void> => {
      // After a shutdown the checkpoint belongs to the next process.
      if (this.disposed || !this.chats.has(chatId)) return;
      const priorMessages = record.messages.slice();
      const abort = new AbortController();
      if (work.aborted) abort.abort();
      const turnStartedAt = Date.now();
      record.activeTurnId = turnId;
      record.abortController = abort;
      record.summary.status = 'running';
      record.summary.updatedAt = turnStartedAt;
      record.summary.lastMessagePreview = text.slice(0, 120);
      if (record.titleSource === 'default' && text.trim()) {
        record.summary.title = text.trim().split('\n')[0].slice(0, 60);
        record.titleSource = 'generated';
      }
      // A resumed turn's prompt is already in the transcript.
      const isNew = !pending.recorded;
      if (isNew) {
        // A prompt that waited stands where it was taken up, after the answer before it.
        userMsg.at = turnStartedAt;
        record.messages.push(userMsg);
      }
      pending.recorded = true;
      pending.runs = (pending.runs ?? 0) + 1;
      this.saveState();
      this.setActiveTurnDelta(1);

      this.events.append({ kind: 'turn_start', chatId, turnId });
      if (isNew) {
        this.events.append({ kind: 'user_message', chatId, turnId, message: userMsg });
      }
      this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
      this.scheduleMirror(chatId);

      const answer = { id: `msg-${crypto.randomUUID()}`, text: '', thinking: '' };
      record.answer = answer;
      let ok = true;
      let errorMsg: string | undefined;
      let stopReason: string | undefined;

      const handleExternalSessionRef = (ref: ExternalSessionRef) => {
        const prev = record.harnessState.externalSession;
        const normalized: ExternalSessionRef = {
          ...ref,
          hostMachineId: ref.hostMachineId ?? this.hostId,
          updatedAt: ref.updatedAt ?? Date.now(),
        };
        record.harnessState.lastExecuted = normalized.harness;
        if (record.harnessState.desired && record.harnessState.desired !== normalized.harness) {
          this.saveState();
          return;
        }
        const changed =
          !prev ||
          prev.harness !== normalized.harness ||
          prev.sessionId !== normalized.sessionId ||
          prev.hostMachineId !== normalized.hostMachineId;
        record.harnessState.externalSession = normalized;
        record.harnessState.desired = normalized.harness;
        this.syncChatHarnessSummary(record);
        if (changed) {
          record.summary.updatedAt = Date.now();
          this.saveState();
          this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
          this.scheduleMirror(chatId);
        }
      };

      const promptFor = () =>
        [
          pending.started ? continuePrompt(pending.prompt) : pending.prompt,
          ...(pending.steers ?? []),
        ].join('\n\n');
      let turnPrompt = promptFor();
      let cannotStart = false;
      const markStarted = () => {
        this.setTurnRetrying(record, undefined);
        if (pending.started) return;
        pending.started = true;
        this.saveState();
      };
      const attemptTurn = async () => {
        const { harness: targetHarness, harnessId: targetHarnessId } =
          this.resolveChatHarness(record);

        // Dispose the live session first if its agent is gone or chat.harness switched mid-thread.
        const { live } = record.harnessState;
        if (
          live &&
          (live.session.isClosed?.() ||
            (targetHarnessId && live.harness && live.harness !== targetHarnessId))
        ) {
          await this.disposeLiveSession(chatId, record);
        }

        if (!record.harnessState.live) {
          // Again, for a turn that waited in the queue.
          const { cwd } = this.requireWorkspace(record.summary.workspaceId);
          const previousHarness =
            record.harnessState.lastExecuted ??
            record.harnessState.externalSession?.harness ??
            (priorMessages.length > 0 || record.tools.length > 0
              ? record.harnessState.desired
              : undefined);

          let resumeRef: ExternalSessionRef | undefined;
          let handoff: TranscriptHandoff | undefined;

          const harnessChanged =
            previousHarness !== undefined &&
            targetHarnessId !== undefined &&
            previousHarness !== targetHarnessId;

          if (harnessChanged) {
            record.harnessState.externalSession = undefined;
            this.syncChatHarnessSummary(record);
            handoff = buildHostTranscriptHandoff(priorMessages, record.tools, previousHarness, {
              ...(this.handoffMaxChars !== undefined ? { maxChars: this.handoffMaxChars } : {}),
            });
          } else if (record.harnessState.externalSession) {
            const saved = record.harnessState.externalSession;
            const sameHarness = !targetHarnessId || saved.harness === targetHarnessId;
            const sameHost = !saved.hostMachineId || saved.hostMachineId === this.hostId;
            if (sameHarness && sameHost) {
              resumeRef = saved;
              if (priorMessages.length > 0 || record.tools.length > 0) {
                handoff = buildHostTranscriptHandoff(priorMessages, record.tools, saved.harness, {
                  ...(this.handoffMaxChars !== undefined ? { maxChars: this.handoffMaxChars } : {}),
                });
              }
            } else {
              record.harnessState.externalSession = undefined;
              this.syncChatHarnessSummary(record);
              handoff = buildHostTranscriptHandoff(priorMessages, record.tools, saved.harness, {
                ...(this.handoffMaxChars !== undefined ? { maxChars: this.handoffMaxChars } : {}),
              });
            }
          }

          let mcpEndpoint: LoopbackMcpEndpoint | undefined;
          let registeredMcp = false;
          const shouldAttachMcp =
            this.mcpRegistry !== undefined &&
            (this.explicitEnableMcp === true ||
              this.hasCallerMcpServer ||
              isExternalHarness(targetHarnessId));

          if (shouldAttachMcp && this.mcpRegistry) {
            const reg = await this.mcpRegistry.registerChat(chatId, cwd);
            mcpEndpoint = reg.endpoint;
            registeredMcp = true;
          }

          try {
            const initialPermissionMode =
              record.summary.permissionMode ?? this.defaultPermissionMode;
            const createdSession = await targetHarness.createSession({
              chatId,
              cwd,
              ...(record.summary.model ? { model: record.summary.model } : {}),
              ...(record.summary.thinkingLevel
                ? { thinkingLevel: record.summary.thinkingLevel }
                : {}),
              permissionMode: initialPermissionMode,
              ...(resumeRef ? { resumeRef } : {}),
              ...(handoff ? { handoff } : {}),
              ...(mcpEndpoint ? { mcpEndpoint } : {}),
              ...(this.systemPromptAppend ? { systemPromptAppend: this.systemPromptAppend } : {}),
              onExternalSessionRef: handleExternalSessionRef,
            });
            if (this.disposed || abort.signal.aborted || !this.chats.has(chatId)) {
              await createdSession.dispose().catch(() => {});
              throw new Error('Turn was stopped during session startup');
            }
            record.harnessState.live = {
              harness: targetHarnessId,
              session: createdSession,
            };
            const latestPermissionMode =
              record.summary.permissionMode ?? this.defaultPermissionMode;
            if (latestPermissionMode !== initialPermissionMode) {
              await createdSession.setPermissionMode?.(latestPermissionMode).catch(() => {});
            }
          } catch (err) {
            cannotStart = true;
            if (registeredMcp) {
              this.mcpRegistry?.unregisterChat(chatId);
            }
            throw err;
          }

          if (targetHarnessId) {
            record.harnessState.lastExecuted = targetHarnessId;
            if (record.harnessState.desired !== targetHarnessId) {
              record.harnessState.desired = targetHarnessId;
              this.syncChatHarnessSummary(record);
              this.saveState();
              this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
              this.scheduleMirror(chatId);
            }
          }
          const initialRef = record.harnessState.live.session.getExternalSessionRef?.();
          if (initialRef) {
            handleExternalSessionRef(initialRef);
          }
        }

        if (abort.signal.aborted) throw new Error('Turn was stopped before it started');
        return record.harnessState.live.session.runTurn({
          turnId,
          prompt: turnPrompt,
          ...(turnImages ? { images: turnImages } : {}),
          signal: abort.signal,
          callbacks: {
            onThinkingDelta: (delta) => {
              if (abort.signal.aborted) return;
              this.setTurnRetrying(record, undefined);
              answer.thinking += delta;
              this.events.emitLive({
                kind: 'thinking_delta',
                chatId,
                turnId,
                messageId: answer.id,
                delta,
              });
            },
            onTextDelta: (delta) => {
              if (abort.signal.aborted) return;
              markStarted();
              answer.text += delta;
              this.events.emitLive({
                kind: 'text_delta',
                chatId,
                turnId,
                messageId: answer.id,
                delta,
              });
            },
            onToolStart: (tool) => {
              if (abort.signal.aborted) return;
              const entry: HostToolCall = {
                id: tool.id,
                turnId,
                name: tool.name,
                input: tool.input,
                status: 'running',
                startedAt: Date.now(),
              };
              record.tools.push(entry);
              markStarted();
              this.saveState();
              this.events.append({ kind: 'tool_call', chatId, turnId, tool: { ...entry } });
              this.scheduleMirror(chatId);
            },
            onToolEnd: (res) => {
              const found = lastTool(record, res.id);
              const endedAt = Date.now();
              if (found) {
                found.output = res.output;
                found.isError = res.isError;
                found.endedAt = endedAt;
                found.status = settledToolStatus(found.status, abort.signal.aborted, res.isError);
              }
              this.saveState();
              this.events.append({
                kind: 'tool_result',
                chatId,
                turnId,
                toolCallId: res.id,
                output: res.output,
                isError: res.isError,
                ...(abort.signal.aborted ? { aborted: true as const } : {}),
                endedAt,
              });
              this.scheduleMirror(chatId);
            },
            requestApproval: async (req) => {
              if (abort.signal.aborted) {
                return 'deny';
              }
              const effectiveMode = record.summary.permissionMode ?? this.defaultPermissionMode;
              if (effectiveMode === 'full' && !req.desktopOnly) {
                return 'allow';
              }
              // An ask that names no call gates the one call running.
              const running = record.tools.filter(
                (t) => t.turnId === turnId && t.status === 'running',
              );
              const tool = req.toolCallId
                ? lastTool(record, req.toolCallId)
                : running.length === 1
                  ? running[0]
                  : undefined;
              if (tool) tool.status = 'waiting_approval';
              record.summary.status = 'waiting_approval';
              this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });

              const pending = this.approvals.request({ ...req, chatId }, abort.signal);
              this.scheduleMirror(chatId);
              const decision = await pending;

              if (tool) {
                tool.status = decision === 'deny' ? 'denied' : 'approved';
              }
              if (!abort.signal.aborted) {
                record.summary.status = 'running';
                this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
                this.scheduleMirror(chatId);
              }
              return decision;
            },
            onContextUsage: (usage) => {
              record.contextUsage = usage;
            },
            onExternalSessionRef: handleExternalSessionRef,
          },
        });
      };

      try {
        if (work.aborted) throw new Error('Turn was stopped before it started');
        if (pending.runs > MAX_TURN_RUNS) {
          throw new Error(
            `The host stopped ${MAX_TURN_RUNS} times while it worked on this request, so it does not start it again. Send it again to go on.`,
          );
        }
        let result: Awaited<ReturnType<typeof attemptTurn>>;
        for (let attempt = 0; ; attempt++) {
          try {
            result = await attemptTurn();
            break;
          } catch (err) {
            if (abort.signal.aborted || cannotStart || classifyFailure(err) !== 'transient') throw err;
            this.setTurnRetrying(record, errorMessageOf(err));
            this.backingOff.add(chatId);
            await sleep(backoffDelay(attempt, this.turnRetry?.initialMs, this.turnRetry?.maxMs), abort.signal);
            this.backingOff.delete(chatId);
            if (abort.signal.aborted) throw err;
            turnPrompt = promptFor();
          }
        }

        stopReason = result.stopReason ?? (abort.signal.aborted ? 'aborted' : 'stop');
        const finalText = result.finalText || answer.text;
        const finalThinking = result.finalThinking ?? (answer.thinking || undefined);
        if (finalText || finalThinking) {
          const assistantMsg: HostMessage = {
            id: answer.id,
            role: 'assistant',
            text: finalText,
            ...(finalThinking ? { thinking: finalThinking } : {}),
            ...(abort.signal.aborted ? { interrupted: true } : {}),
            at: Date.now(),
          };
          record.messages.push(assistantMsg);
          record.summary.lastMessagePreview = finalText.slice(0, 120);
          this.events.append({
            kind: 'assistant_message',
            chatId,
            turnId,
            message: assistantMsg,
          });
        }
      } catch (err) {
        stopReason = abort.signal.aborted ? 'aborted' : 'error';
        if (!abort.signal.aborted) {
          ok = false;
          errorMsg = err instanceof Error ? err.message : String(err);
        } else if (answer.text) {
          const partialMsg: HostMessage = {
            id: answer.id,
            role: 'assistant',
            text: answer.text,
            ...(answer.thinking ? { thinking: answer.thinking } : {}),
            interrupted: true,
            at: Date.now(),
          };
          record.messages.push(partialMsg);
          this.events.append({
            kind: 'assistant_message',
            chatId,
            turnId,
            message: partialMsg,
          });
        }
      } finally {
        this.setTurnRetrying(record, undefined);
        // A shutdown keeps the checkpoint so the next process picks the turn up.
        if (!this.disposed) {
          record.pendingTurns = record.pendingTurns.filter((p) => p.turnId !== turnId);
        }
        const interrupted = abort.signal.aborted;
        const endedAt = Date.now();
        const workedMs = Math.max(0, endedAt - turnStartedAt);
        const resolvedStopReason = stopReason ?? (interrupted ? 'aborted' : ok ? 'stop' : 'error');
        for (const tool of record.tools) {
          if (tool.turnId !== turnId || tool.endedAt !== undefined) continue;
          if (interrupted) tool.status = 'aborted';
          else if (tool.status !== 'denied') tool.status = 'error';
          tool.endedAt = endedAt;
        }
        record.activeTurnId = null;
        record.answer = null;
        record.abortController = null;
        record.summary.status = ok ? 'idle' : 'error';
        record.summary.updatedAt = endedAt;
        this.setActiveTurnDelta(-1);
        this.events.append({
          kind: 'turn_end',
          chatId,
          turnId,
          ok,
          startedAt: turnStartedAt,
          workedMs,
          stopReason: resolvedStopReason,
          ...(interrupted ? { interrupted: true } : {}),
          ...(errorMsg ? { error: errorMsg } : {}),
          ...(record.contextUsage ? { contextUsage: record.contextUsage } : {}),
        });
        this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
        this.saveState();
        this.scheduleMirror(chatId);
      }
    };

    record.queue = record.queue.then(run, run);
    return { turnId, steered: false };
  }

  async steer(chatId: string, text: string): Promise<{ steered: boolean }> {
    const record = this.requireChat(chatId);
    if (!record.activeTurnId || (!record.harnessState.live && !this.backingOff.has(chatId))) {
      return { steered: false };
    }
    const res = await this.prompt(chatId, { text, whenBusy: 'steer' });
    return { steered: res.steered };
  }

  async interrupt(chatId: string): Promise<{ stopped: boolean }> {
    const record = this.requireChat(chatId);
    if (!record.abortController) {
      return { stopped: false };
    }
    record.abortController.abort();
    this.approvals.denyForChat(chatId, 'interrupted');
    // Before the agent has wound down, or a restart meanwhile would run the turn again.
    record.pendingTurns = record.pendingTurns.filter((p) => p.turnId !== record.activeTurnId);
    this.saveState();
    return { stopped: true };
  }

  async listApprovals(chatId?: string): Promise<HostApprovalRequest[]> {
    return this.approvals.list(chatId);
  }

  async resolveApproval(
    approvalId: string,
    decision: HostApprovalDecision,
    opts?: { resolvedBy?: string; isRemote?: boolean },
  ): Promise<HostApprovalDecideResult> {
    return this.approvals.decide(approvalId, decision, opts);
  }

  async listModels(): Promise<HostModelInfo[]> {
    if (this.extraHarnesses.size <= 1) {
      return this.harness.listModels();
    }
    const seen = new Set<string>();
    const all: HostModelInfo[] = [];
    const candidates = new Set<HostHarness>([this.harness, ...this.extraHarnesses.values()]);
    for (const h of candidates) {
      const models = await h.listModels();
      for (const m of models) {
        const key = `${m.provider}:${m.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(m);
      }
    }
    return all;
  }

  async setModel(
    chatId: string,
    provider: string,
    id: string,
    explicitHarness?: HarnessId,
  ): Promise<{ ok: boolean }> {
    const record = this.requireChat(chatId);
    record.summary.model = { provider, id };
    record.summary.updatedAt = Date.now();
    const nextHarness = explicitHarness ?? harnessFromProvider(provider);
    if (this.resolveHarnessById(nextHarness) && record.harnessState.desired !== nextHarness) {
      record.harnessState.desired = nextHarness;
      if (record.harnessState.externalSession?.harness !== nextHarness) {
        record.harnessState.externalSession = undefined;
      }
      this.syncChatHarnessSummary(record);
      if (
        record.harnessState.live &&
        record.harnessState.live.harness &&
        record.harnessState.live.harness !== nextHarness &&
        !record.activeTurnId
      ) {
        await this.disposeLiveSession(chatId, record);
      }
    }
    const live = record.harnessState.live;
    if (live && (!live.harness || live.harness === nextHarness)) {
      await live.session.setModel?.(provider, id);
    }
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    return { ok: true };
  }

  async setThinkingLevel(chatId: string, level: string): Promise<{ ok: boolean }> {
    const record = this.requireChat(chatId);
    record.summary.thinkingLevel = level;
    record.summary.updatedAt = Date.now();
    await record.harnessState.live?.session.setThinkingLevel?.(level);
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    return { ok: true };
  }

  async getDefaultPermissionMode(): Promise<PermissionMode> {
    return this.defaultPermissionMode;
  }

  async setDefaultPermissionMode(
    mode: PermissionMode,
  ): Promise<{ permissionMode: PermissionMode }> {
    assertPermissionMode(mode);
    if (this.defaultPermissionMode === mode) {
      return { permissionMode: mode };
    }
    this.defaultPermissionMode = mode;
    this.persistedDefaultPermissionMode = mode;
    this.saveState();
    this.events.append({ kind: 'permission_mode_changed', permissionMode: mode });
    return { permissionMode: mode };
  }

  async setChatPermissionMode(
    chatId: string,
    mode: PermissionMode,
  ): Promise<{ permissionMode: PermissionMode }> {
    assertPermissionMode(mode);
    const record = this.requireChat(chatId);
    if (record.summary.permissionMode === mode) {
      return { permissionMode: mode };
    }
    record.summary.permissionMode = mode;
    record.summary.updatedAt = Date.now();
    await record.harnessState.live?.session.setPermissionMode?.(mode).catch(() => {});
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.events.append({ kind: 'permission_mode_changed', chatId, permissionMode: mode });
    this.scheduleMirror(chatId);
    return { permissionMode: mode };
  }

  async setChatContentSync(chatId: string, enabled: boolean): Promise<HostChatSummary> {
    const record = this.requireChat(chatId);
    if (enabled === (record.summary.contentSync !== false)) return { ...record.summary };
    if (enabled) {
      // The rest of a turn would tell what the first half was about.
      if (record.activeTurnId || record.pendingTurns.length > 0) {
        throw Object.assign(
          new Error('wait for the turn to end before you switch content sync on'),
          { status: 409 },
        );
      }
      record.privateUntil = { messages: record.messages.length, tools: record.tools.length };
      delete record.summary.contentSync;
    } else {
      record.summary.contentSync = false;
    }
    record.summary.updatedAt = Date.now();
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.scheduleMirror(chatId);
    return { ...record.summary };
  }

  async fsList(workspaceId: string, relPath = '') {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceListDir(ws.cwd, relPath);
  }

  async fsRead(workspaceId: string, relPath: string, maxBytes?: number) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceReadFile(ws.cwd, relPath, maxBytes);
  }

  async fsWrite(workspaceId: string, relPath: string, content: string) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceWriteFile(ws.cwd, relPath, content);
    this.events.append({ kind: 'fs_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async fsSearch(workspaceId: string, query: string, limit?: number) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceSearchFiles(ws.cwd, query, limit);
  }

  async gitStatus(workspaceId: string) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceGitStatus(ws.cwd, this.gitEnv);
  }

  async gitDiff(workspaceId: string, relPath?: string, staged?: boolean) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceGitDiff(ws.cwd, relPath, staged, this.gitEnv);
  }

  async gitStage(workspaceId: string, paths: string[]) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitStage(ws.cwd, paths, this.gitEnv);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitUnstage(workspaceId: string, paths: string[]) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitUnstage(ws.cwd, paths, this.gitEnv);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitCommit(workspaceId: string, message: string) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitCommit(ws.cwd, message, this.gitEnv);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitLog(workspaceId: string, limit?: number) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceGitLog(ws.cwd, limit, this.gitEnv);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.work.abort();
    for (const [chatId, record] of this.chats) {
      record.abortController?.abort();
      this.approvals.denyForChat(chatId, 'shutdown');
      await this.disposeLiveSession(chatId, record);
    }
    this.approvals.bumpEpoch('shutdown');
    await this.mcpRegistry?.close();
    const uniqueHarnesses = new Set<HostHarness>([this.harness, ...this.extraHarnesses.values()]);
    await Promise.allSettled([...uniqueHarnesses].map((h) => h.dispose?.()));
  }
}
