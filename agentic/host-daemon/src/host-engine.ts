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
import type { HarnessSession, HarnessTurnCallbacks, HostHarness } from './harness.js';
import {
  HeadlessMcpRegistry,
  type HeadlessPlanEventHandler,
  type PreflightBinaryChecker,
} from './headless-mcp.js';
import { assertPermissionMode } from './permission-mode.js';
import { continuePrompt, isTransientTurnFailure, waitForTurnRetry } from './resilience.js';
import { settledToolStatus } from './tool-status.js';
import type {
  HostApprovalDecision,
  HostApprovalRequest,
  HostChatSnapshot,
  HostChatSummary,
  HostController,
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
  workspaceGitCommit,
  workspaceGitDiff,
  workspaceGitLog,
  workspaceGitStage,
  workspaceGitStatus,
  workspaceGitUnstage,
  workspaceListDir,
  workspaceReadFile,
  workspaceSearchFiles,
  workspaceWriteFile,
} from './workspace-ops.js';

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
  /** Optional directory for durable WAL & state.json. Omit for pure in-memory mode. */
  stateDir?: string;
  harness: HostHarness;
  /** Optional additional harnesses keyed by HarnessId for live mid-thread switching. */
  harnesses?: Partial<Record<HarnessId, HostHarness>>;
  /** Optional dynamic harness resolver for live mid-thread switching. */
  resolveHarness?: (harness: HarnessId) => HostHarness | undefined;
  initialWorkspaces?: Array<{ id?: string; name?: string; cwd: string }>;
  /** Explicit default permission mode override (e.g. CLI --yolo / --permission-mode or env). Overrides persisted state. */
  defaultPermissionMode?: PermissionMode;
  /** Fallback default permission mode when persisted state has none (e.g. config.json). Defaults to 'workspace'. */
  initialDefaultPermissionMode?: PermissionMode;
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
  turnRetry?: { initialMs?: number; maxMs?: number };
}

type LocalChatSummary = Omit<HostChatSummary, 'harness' | 'externalSession'> & {
  harness?: HarnessId;
  externalSession?: ExternalSessionRef;
};

interface PendingTurn {
  turnId: string;
  userMessage: HostMessage;
  images?: PromptInput['images'];
  steers?: string[];
  started?: boolean;
}

interface ChatRecord {
  summary: LocalChatSummary;
  messages: HostMessage[];
  tools: HostToolCall[];
  pendingTurns: PendingTurn[];
  activeTurnId: string | null;
  abortController: AbortController | null;
  canSteer?: boolean;
  contextUsage: { tokens: number; contextWindow: number; percent: number } | null;
  session?: HarnessSession;
  sessionHarness?: HarnessId;
  lastActiveHarness?: HarnessId;
  queue: Promise<void>;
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

type HandoffTimelineItem =
  | { kind: 'user'; ts: number; order: 0; seq: number; message: HostMessage }
  | { kind: 'tool_call'; ts: number; order: 1; seq: number; tool: HostToolCall }
  | { kind: 'tool_result'; ts: number; order: 2; seq: number; tool: HostToolCall }
  | { kind: 'assistant'; ts: number; order: 3; seq: number; message: HostMessage };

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

  for (const msg of messages) {
    if (msg.role === 'user') {
      timeline.push({ kind: 'user', ts: msg.at, order: 0, seq: seq++, message: msg });
    } else if (msg.role === 'assistant') {
      timeline.push({ kind: 'assistant', ts: msg.at, order: 3, seq: seq++, message: msg });
    }
  }

  for (const tool of tools) {
    timeline.push({ kind: 'tool_call', ts: tool.startedAt, order: 1, seq: seq++, tool });
    if (tool.endedAt !== undefined || tool.output !== undefined) {
      timeline.push({
        kind: 'tool_result',
        ts: tool.endedAt ?? tool.startedAt,
        order: 2,
        seq: seq++,
        tool,
      });
    }
  }

  timeline.sort((a, b) => a.ts - b.ts || a.order - b.order || a.seq - b.seq);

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
          item.tool.isError || item.tool.status === 'error' || item.tool.status === 'denied',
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
  private readonly turnRetry?: HostEngineOptions['turnRetry'];

  private readonly workspaces = new Map<string, HostWorkspace>();
  private readonly chats = new Map<string, ChatRecord>();
  private persistedDefaultPermissionMode?: PermissionMode;
  private defaultPermissionMode: PermissionMode = DEFAULT_PERMISSION_MODE;
  private activeTurns = 0;
  private disposed = false;

  constructor(options: HostEngineOptions) {
    this.hostId = options.hostId ?? `host-${crypto.randomUUID()}`;
    this.kind = options.kind ?? 'headless';
    this.version = options.version ?? '0.2.0';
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
    this.defaultPermissionMode =
      options.defaultPermissionMode ??
      this.persistedDefaultPermissionMode ??
      options.initialDefaultPermissionMode ??
      DEFAULT_PERMISSION_MODE;

    let stateDirty = false;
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
    this.resumeFromCheckpoint();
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

  private resolveChatHarness(record: ChatRecord): {
    harness: HostHarness;
    harnessId: HarnessId | undefined;
  } {
    if (record.summary.harness) {
      const matched = this.resolveHarnessById(record.summary.harness);
      if (matched) {
        return { harness: matched, harnessId: resolveHarnessId(matched) ?? record.summary.harness };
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
        workspaces?: HostWorkspace[];
        chats?: Array<{
          summary: LocalChatSummary;
          messages: HostMessage[];
          tools: HostToolCall[];
          pendingTurns?: PendingTurn[];
        }>;
      };
      if (isPermissionMode(raw.defaultPermissionMode)) {
        this.persistedDefaultPermissionMode = raw.defaultPermissionMode;
      }
      for (const w of raw.workspaces ?? []) {
        this.workspaces.set(w.id, w);
      }
      for (const c of raw.chats ?? []) {
        const { permissionMode, ...restSummary } = c.summary;
        const lastActiveHarness = c.summary.externalSession?.harness ?? c.summary.harness;
        this.chats.set(c.summary.id, {
          summary: {
            ...restSummary,
            status: 'idle',
            ...(isPermissionMode(permissionMode) ? { permissionMode } : {}),
          },
          messages: c.messages ?? [],
          tools: c.tools ?? [],
          pendingTurns: c.pendingTurns ?? [],
          activeTurnId: null,
          abortController: null,
          contextUsage: null,
          ...(lastActiveHarness ? { lastActiveHarness } : {}),
          queue: Promise.resolve(),
        });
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
      workspaces: [...this.workspaces.values()],
      chats: [...this.chats.values()].map((c) => ({
        summary: c.summary,
        messages: c.messages,
        tools: c.tools,
        ...(c.pendingTurns.length > 0 ? { pendingTurns: c.pendingTurns } : {}),
      })),
    };
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  private resumeFromCheckpoint(): void {
    let settled = false;
    for (const [chatId, record] of this.chats) {
      settled = this.settleOpenTools(record, true) || settled;
      const ws = this.workspaces.get(record.summary.workspaceId);
      if (!ws) continue;
      if (record.pendingTurns.length === 0) this.scheduleMirror(chatId);
      for (const pending of record.pendingTurns) this.enqueueTurn(record, ws, pending);
    }
    if (settled) this.saveState();
  }

  private settleOpenTools(record: ChatRecord, interrupted: boolean, turnId?: string): boolean {
    let settled = false;
    const endedAt = Date.now();
    for (const tool of record.tools) {
      if (tool.endedAt !== undefined || (turnId !== undefined && tool.turnId !== turnId)) continue;
      tool.status = settledToolStatus(tool.status, interrupted, true);
      tool.isError = true;
      tool.endedAt = endedAt;
      this.events.append({
        kind: 'tool_result',
        chatId: record.summary.id,
        turnId: tool.turnId,
        toolCallId: tool.id,
        output: tool.output,
        isError: true,
        ...(interrupted ? { aborted: true as const } : {}),
        endedAt,
      });
      settled = true;
    }
    return settled;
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
    const snapshot = this.buildSnapshot(record);
    // Strictly fire-and-forget: Postgres outages never stall live turns.
    void this.mirror.onSnapshotChanged(snapshot, ws).catch(() => {});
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
    return ws;
  }

  private requireChat(chatId: string): ChatRecord {
    const chat = this.chats.get(chatId);
    if (!chat) {
      throw Object.assign(new Error(`chat '${chatId}' not found`), { status: 404 });
    }
    return chat;
  }

  async getFacts(): Promise<HostFacts> {
    return {
      hostname: this.hostname,
      platform: process.platform,
      arch: process.arch,
      version: this.version,
      kind: this.kind,
      workspaces: [...this.workspaces.values()].map((w) => ({
        id: w.id,
        name: w.name,
        cwd: w.cwd,
      })),
      capabilities: ['agent', 'fs', 'git', 'approvals', 'steer', 'interrupt', 'replay'],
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
    return [...this.workspaces.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async addWorkspace(input: { name?: string; cwd: string }): Promise<HostWorkspace> {
    const cwd = path.resolve(input.cwd);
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

  async createChat(input: {
    workspaceId: string;
    title?: string;
    permissionMode?: PermissionMode;
    harness?: HarnessId;
  }): Promise<HostChatSummary> {
    this.requireWorkspace(input.workspaceId);
    if (input.permissionMode !== undefined) {
      assertPermissionMode(input.permissionMode);
    }
    const now = Date.now();
    const initialHarness = input.harness ?? resolveHarnessId(this.harness);
    const summary: LocalChatSummary = {
      id: `chat-${crypto.randomUUID()}`,
      workspaceId: input.workspaceId,
      title: input.title?.trim() || 'New chat',
      status: 'idle',
      createdAt: now,
      updatedAt: now,
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      ...(initialHarness ? { harness: initialHarness } : {}),
    };
    const record: ChatRecord = {
      summary,
      messages: [],
      tools: [],
      pendingTurns: [],
      activeTurnId: null,
      abortController: null,
      contextUsage: null,
      queue: Promise.resolve(),
    };
    this.chats.set(summary.id, record);
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...summary } });
    this.scheduleMirror(summary.id);
    return { ...summary };
  }

  async renameChat(chatId: string, title: string): Promise<HostChatSummary | null> {
    const record = this.chats.get(chatId);
    if (!record) return null;
    record.summary.title = title.trim() || record.summary.title;
    record.summary.updatedAt = Date.now();
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.scheduleMirror(chatId);
    return { ...record.summary };
  }

  async deleteChat(chatId: string): Promise<boolean> {
    const record = this.chats.get(chatId);
    if (!record) return false;
    record.pendingTurns = [];
    record.abortController?.abort();
    this.approvals.denyForChat(chatId, 'deleted');
    await record.session?.dispose().catch(() => {});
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
    return record ? { ...this.buildSnapshot(record), now: Date.now() } : null;
  }

  /** Switch the harness assigned to a chat mid-thread (triggers bounded handoff on next turn). */
  async setHarness(chatId: string, harness: HarnessId): Promise<HostChatSummary> {
    const record = this.requireChat(chatId);
    const prevHarness = record.summary.harness;
    record.summary.harness = harness;
    record.summary.updatedAt = Date.now();
    if (
      record.session &&
      record.sessionHarness &&
      record.sessionHarness !== harness &&
      !record.activeTurnId
    ) {
      await record.session.dispose().catch(() => {});
      record.session = undefined;
      record.sessionHarness = undefined;
      this.mcpRegistry?.unregisterChat(chatId);
    }
    if (prevHarness !== harness) {
      this.saveState();
      this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
      this.scheduleMirror(chatId);
    }
    return { ...record.summary };
  }

  async prompt(chatId: string, input: PromptInput): Promise<{ turnId: string; steered: boolean }> {
    if (this.disposed) throw new Error('Host is shut down');
    const record = this.requireChat(chatId);
    const ws = this.requireWorkspace(record.summary.workspaceId);
    const text = input.text ?? '';
    const clientMessageId = input.clientMessageId?.trim() || undefined;
    if (!text.trim() && !(input.images && input.images.length > 0)) {
      throw Object.assign(new Error('prompt text or attachment is required'), { status: 400 });
    }

    if (!record.summary.permissionMode) {
      record.summary.permissionMode = this.defaultPermissionMode;
      this.saveState();
    }

    const active = record.pendingTurns.find((turn) => turn.turnId === record.activeTurnId);
    if (
      active &&
      !record.abortController?.signal.aborted &&
      input.whenBusy === 'steer' &&
      !input.images?.length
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
      (active.steers ??= []).push(text);
      this.saveState();
      if (record.canSteer) record.session?.steer(text);
      this.events.append({
        kind: 'steered',
        chatId,
        turnId: active.turnId,
        message: steeredMsg,
      });
      this.scheduleMirror(chatId);
      return { turnId: active.turnId, steered: true };
    }

    const turnId = `turn-${crypto.randomUUID()}`;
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
    const pending: PendingTurn = {
      turnId,
      userMessage: userMsg,
      ...(input.images?.length ? { images: input.images.map((image) => ({ ...image })) } : {}),
    };
    record.pendingTurns.push(pending);
    this.saveState();
    this.enqueueTurn(record, ws, pending);
    return { turnId, steered: false };
  }

  private enqueueTurn(record: ChatRecord, ws: HostWorkspace, pending: PendingTurn): void {
    const chatId = record.summary.id;
    const { turnId, userMessage: userMsg } = pending;
    const text = userMsg.text;
    const turnImages: ChatImageInput[] | undefined = pending.images?.map((i) => ({
      data: i.base64,
      mimeType: i.mimeType,
    }));
    const run = async (): Promise<void> => {
      if (this.disposed || !this.chats.has(chatId) || !record.pendingTurns.includes(pending)) return;
      const userIndex = record.messages.findIndex((message) => message.id === userMsg.id);
      const isNew = userIndex === -1;
      const priorMessages = record.messages.slice(0, isNew ? record.messages.length : userIndex);
      const abort = new AbortController();
      record.activeTurnId = turnId;
      record.abortController = abort;
      record.summary.status = 'running';
      record.summary.updatedAt = Date.now();
      record.summary.lastMessagePreview = text.slice(0, 120);
      if (record.summary.title === 'New chat' && text.trim()) {
        record.summary.title = text.trim().split('\n')[0].slice(0, 60);
      }
      if (isNew) record.messages.push(userMsg);
      this.saveState();
      this.setActiveTurnDelta(1);

      this.events.append({ kind: 'turn_start', chatId, turnId });
      if (isNew) this.events.append({ kind: 'user_message', chatId, turnId, message: userMsg });
      this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
      this.scheduleMirror(chatId);

      const assistantMsgId = `msg-${crypto.randomUUID()}`;
      let accumulatedText = '';
      let accumulatedThinking = '';
      let ok = true;
      let errorMsg: string | undefined;

      const markStarted = () => {
        if (pending.started) return;
        pending.started = true;
        this.saveState();
      };
      const handleExternalSessionRef = (ref: ExternalSessionRef) => {
        if (this.disposed || !this.chats.has(chatId)) return;
        const prev = record.summary.externalSession;
        const normalized: ExternalSessionRef = {
          ...ref,
          hostMachineId: ref.hostMachineId ?? this.hostId,
          cwd: ref.cwd ?? ws.cwd,
          updatedAt: ref.updatedAt ?? Date.now(),
        };
        const changed =
          !prev ||
          prev.harness !== normalized.harness ||
          prev.sessionId !== normalized.sessionId ||
          prev.hostMachineId !== normalized.hostMachineId ||
          prev.cwd !== normalized.cwd;
        record.summary.externalSession = normalized;
        record.summary.harness = normalized.harness;
        record.lastActiveHarness = normalized.harness;
        if (changed) {
          record.summary.updatedAt = Date.now();
          this.saveState();
          this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
          this.scheduleMirror(chatId);
        }
      };

      const ensureSession = async (): Promise<HarnessSession> => {
        const { harness: targetHarness, harnessId: targetHarnessId } =
          this.resolveChatHarness(record);

        // If chat.harness switched mid-thread while a live session existed, dispose it first.
        if (
          record.session &&
          targetHarnessId &&
          record.sessionHarness &&
          record.sessionHarness !== targetHarnessId
        ) {
          await record.session.dispose().catch(() => {});
          record.session = undefined;
          record.sessionHarness = undefined;
          this.mcpRegistry?.unregisterChat(chatId);
        }

        if (!record.session) {
          const previousHarness =
            record.lastActiveHarness ??
            record.summary.externalSession?.harness ??
            (priorMessages.length > 0 || record.tools.length > 0
              ? record.summary.harness
              : undefined);

          let resumeRef: ExternalSessionRef | undefined;
          let handoff: TranscriptHandoff | undefined;

          const harnessChanged =
            previousHarness !== undefined &&
            targetHarnessId !== undefined &&
            previousHarness !== targetHarnessId;

          if (harnessChanged) {
            record.summary.externalSession = undefined;
            handoff = buildHostTranscriptHandoff(priorMessages, record.tools, previousHarness, {
              ...(this.handoffMaxChars !== undefined ? { maxChars: this.handoffMaxChars } : {}),
            });
          } else if (record.summary.externalSession) {
            const saved = record.summary.externalSession;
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
              record.summary.externalSession = undefined;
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
            const reg = await this.mcpRegistry.registerChat(chatId, ws.cwd);
            mcpEndpoint = reg.endpoint;
            registeredMcp = true;
          }

          try {
            const initialPermissionMode =
              record.summary.permissionMode ?? this.defaultPermissionMode;
            const createdSession = await targetHarness.createSession({
              chatId,
              cwd: ws.cwd,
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
            if (this.disposed || !this.chats.has(chatId)) {
              await createdSession.dispose().catch(() => {});
              if (registeredMcp) this.mcpRegistry?.unregisterChat(chatId);
              throw new Error('Chat was deleted or host shut down during session startup');
            }
            record.session = createdSession;
            const latestPermissionMode =
              record.summary.permissionMode ?? this.defaultPermissionMode;
            if (latestPermissionMode !== initialPermissionMode) {
              await createdSession.setPermissionMode?.(latestPermissionMode).catch(() => {});
            }
          } catch (err) {
            if (registeredMcp) {
              this.mcpRegistry?.unregisterChat(chatId);
            }
            throw err;
          }

          record.sessionHarness = targetHarnessId;
          if (targetHarnessId) {
            record.lastActiveHarness = targetHarnessId;
            if (record.summary.harness !== targetHarnessId) {
              record.summary.harness = targetHarnessId;
              this.saveState();
              this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
            }
          }
          const initialRef = record.session.getExternalSessionRef?.();
          if (initialRef) {
            handleExternalSessionRef(initialRef);
          }
        }

        return record.session;
      };

      const runAttempt = async (): ReturnType<HarnessSession['runTurn']> => {
        const session = await ensureSession();
        abort.signal.throwIfAborted();
        const attemptTools = new Map<string, HostToolCall>();
        let live = true;
        const isLive = () => live && !this.disposed;
        const callbacks: HarnessTurnCallbacks = {
          onThinkingDelta: (delta) => {
            if (!isLive() || abort.signal.aborted) return;
            markStarted();
            accumulatedThinking += delta;
            this.events.emitLive({
              kind: 'thinking_delta',
              chatId,
              turnId,
              messageId: assistantMsgId,
              delta,
            });
          },
          onTextDelta: (delta) => {
            if (!isLive() || abort.signal.aborted) return;
            markStarted();
            accumulatedText += delta;
            this.events.emitLive({
              kind: 'text_delta',
              chatId,
              turnId,
              messageId: assistantMsgId,
              delta,
            });
          },
          onToolStart: (tool) => {
            if (!isLive() || abort.signal.aborted) return;
            const entry: HostToolCall = {
              id: record.tools.some((previous) => previous.id === tool.id)
                ? `tool-${crypto.randomUUID()}`
                : tool.id,
              turnId,
              name: tool.name,
              input: tool.input,
              status: 'running',
              startedAt: Date.now(),
            };
            record.tools.push(entry);
            attemptTools.set(tool.id, entry);
            pending.started = true;
            this.saveState();
            this.events.append({ kind: 'tool_call', chatId, turnId, tool: { ...entry } });
          },
          onToolEnd: (res) => {
            if (!isLive()) return;
            const found = attemptTools.get(res.id);
            const endedAt = Date.now();
            if (found) {
              found.output = res.output;
              found.isError = res.isError;
              found.endedAt = endedAt;
              found.status = settledToolStatus(found.status, abort.signal.aborted, res.isError);
              this.saveState();
            }
            this.events.append({
              kind: 'tool_result',
              chatId,
              turnId,
              toolCallId: found?.id ?? res.id,
              output: res.output,
              isError: res.isError,
              ...(abort.signal.aborted ? { aborted: true as const } : {}),
              endedAt,
            });
          },
          requestApproval: async (req) => {
            if (!isLive() || abort.signal.aborted) {
              return 'deny';
            }
            const effectiveMode = record.summary.permissionMode ?? this.defaultPermissionMode;
            if (effectiveMode === 'full' && !req.desktopOnly) {
              return 'allow';
            }
            // pi's `confirm` names no call, so an id-less ask gates the one call running.
            const running = [...attemptTools.values()].filter((t) => t.status === 'running');
            const tool = req.toolCallId
              ? attemptTools.get(req.toolCallId)
              : running.length === 1
                ? running[0]
                : undefined;
            if (tool) tool.status = 'waiting_approval';
            record.summary.status = 'waiting_approval';
            this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });

            const pending = this.approvals.request(
              { ...req, ...(req.toolCallId && tool ? { toolCallId: tool.id } : {}), chatId },
              abort.signal,
            );
            this.scheduleMirror(chatId);
            const decision = await pending;

            if (!isLive()) return 'deny';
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
            if (isLive()) record.contextUsage = usage;
          },
          onExternalSessionRef: (ref) => {
            if (isLive()) handleExternalSessionRef(ref);
          },
        };
        const prompt = [pending.started ? continuePrompt(text) : text, ...(pending.steers ?? [])]
          .join('\n\n');
        record.canSteer = true;
        try {
          return await session.runTurn({
            turnId,
            prompt,
            ...(turnImages ? { images: turnImages } : {}),
            signal: abort.signal,
            callbacks,
          });
        } finally {
          live = false;
          record.canSteer = false;
        }
      };

      try {
        let result: Awaited<ReturnType<HarnessSession['runTurn']>>;
        let attemptTextStart = 0;
        for (let attempt = 0; ; attempt++) {
          attemptTextStart = accumulatedText.length;
          try {
            result = await runAttempt();
            break;
          } catch (err) {
            if (abort.signal.aborted || !isTransientTurnFailure(err)) throw err;
            this.approvals.denyForChat(chatId, 'retrying');
            if (this.settleOpenTools(record, true, turnId)) this.saveState();
            if (record.summary.status !== 'running') {
              record.summary.status = 'running';
              this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
            }
            this.scheduleMirror(chatId);
            await waitForTurnRetry(
              backoffDelay(attempt, this.turnRetry?.initialMs, this.turnRetry?.maxMs),
              abort.signal,
            );
            abort.signal.throwIfAborted();
            if (record.session && isExternalHarness(record.sessionHarness)) {
              await record.session.dispose().catch(() => {});
              record.session = undefined;
              record.sessionHarness = undefined;
              this.mcpRegistry?.unregisterChat(chatId);
            }
          }
        }

        if (this.disposed) return;
        const finalText = result.finalText
          ? accumulatedText.slice(0, attemptTextStart) + result.finalText
          : accumulatedText;
        const finalThinking = result.finalThinking ?? (accumulatedThinking || undefined);
        if (finalText || finalThinking) {
          const assistantMsg: HostMessage = {
            id: assistantMsgId,
            role: 'assistant',
            text: finalText,
            ...(finalThinking ? { thinking: finalThinking } : {}),
            ...(abort.signal.aborted ? { interrupted: true } : {}),
            at: Date.now(),
          };
          record.messages.push(assistantMsg);
          record.summary.lastMessagePreview = finalText.slice(0, 120);
          record.pendingTurns = record.pendingTurns.filter((turn) => turn !== pending);
          this.saveState();
          this.events.append({
            kind: 'assistant_message',
            chatId,
            turnId,
            message: assistantMsg,
          });
        }
      } catch (err) {
        if (!abort.signal.aborted) {
          ok = false;
          errorMsg = err instanceof Error ? err.message : String(err);
        } else if (!this.disposed && accumulatedText) {
          const partialMsg: HostMessage = {
            id: assistantMsgId,
            role: 'assistant',
            text: accumulatedText,
            ...(accumulatedThinking ? { thinking: accumulatedThinking } : {}),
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
        const interrupted = abort.signal.aborted;
        record.activeTurnId = null;
        record.abortController = null;
        if (!this.disposed) {
          this.settleOpenTools(record, interrupted, turnId);
          record.pendingTurns = record.pendingTurns.filter((turn) => turn !== pending);
          record.summary.status = ok ? 'idle' : 'error';
          record.summary.updatedAt = Date.now();
          this.saveState();
          this.events.append({
            kind: 'turn_end',
            chatId,
            turnId,
            ok,
            ...(interrupted ? { interrupted: true } : {}),
            ...(errorMsg ? { error: errorMsg } : {}),
            ...(record.contextUsage ? { contextUsage: record.contextUsage } : {}),
          });
          this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
          this.scheduleMirror(chatId);
        }
        this.setActiveTurnDelta(-1);
      }
    };

    record.queue = record.queue.then(run, run);
  }

  async steer(chatId: string, text: string): Promise<{ steered: boolean }> {
    const record = this.requireChat(chatId);
    if (!record.activeTurnId || record.abortController?.signal.aborted) {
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
    record.pendingTurns = record.pendingTurns.filter((turn) => turn.turnId !== record.activeTurnId);
    this.saveState();
    record.abortController.abort();
    this.approvals.denyForChat(chatId, 'interrupted');
    return { stopped: true };
  }

  async listApprovals(chatId?: string): Promise<HostApprovalRequest[]> {
    return this.approvals.list(chatId);
  }

  async resolveApproval(
    approvalId: string,
    decision: HostApprovalDecision,
    opts?: { resolvedBy?: string; isRemote?: boolean },
  ): Promise<{ resolved: boolean; reason?: string }> {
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
    if (this.resolveHarnessById(nextHarness) && record.summary.harness !== nextHarness) {
      record.summary.harness = nextHarness;
      if (!isExternalHarness(nextHarness)) {
        record.summary.externalSession = undefined;
      }
      if (
        record.session &&
        record.sessionHarness &&
        record.sessionHarness !== nextHarness &&
        !record.activeTurnId
      ) {
        await record.session.dispose().catch(() => {});
        record.session = undefined;
        record.sessionHarness = undefined;
        this.mcpRegistry?.unregisterChat(chatId);
      }
    }
    const chatHarness = explicitHarness ?? record.summary.harness;
    if (!record.sessionHarness || record.sessionHarness === chatHarness) {
      await record.session?.setModel?.(provider, id);
    }
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    return { ok: true };
  }

  async setThinkingLevel(chatId: string, level: string): Promise<{ ok: boolean }> {
    const record = this.requireChat(chatId);
    record.summary.thinkingLevel = level;
    record.summary.updatedAt = Date.now();
    await record.session?.setThinkingLevel?.(level);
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
    await record.session?.setPermissionMode?.(mode).catch(() => {});
    this.saveState();
    this.events.append({ kind: 'chat_updated', chat: { ...record.summary } });
    this.events.append({ kind: 'permission_mode_changed', chatId, permissionMode: mode });
    this.scheduleMirror(chatId);
    return { permissionMode: mode };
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
    return workspaceGitStatus(ws.cwd);
  }

  async gitDiff(workspaceId: string, relPath?: string, staged?: boolean) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceGitDiff(ws.cwd, relPath, staged);
  }

  async gitStage(workspaceId: string, paths: string[]) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitStage(ws.cwd, paths);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitUnstage(workspaceId: string, paths: string[]) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitUnstage(ws.cwd, paths);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitCommit(workspaceId: string, message: string) {
    const ws = this.requireWorkspace(workspaceId);
    const res = await workspaceGitCommit(ws.cwd, message);
    this.events.append({ kind: 'git_changed', workspaceId, cwd: ws.cwd });
    return res;
  }

  async gitLog(workspaceId: string, limit?: number) {
    const ws = this.requireWorkspace(workspaceId);
    return workspaceGitLog(ws.cwd, limit);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    for (const [chatId, record] of this.chats) {
      record.abortController?.abort();
      this.approvals.denyForChat(chatId, 'shutdown');
    }
    for (const record of this.chats.values()) {
      await record.session?.dispose().catch(() => {});
    }
    this.approvals.bumpEpoch('shutdown');
    await this.mcpRegistry?.close();
    const uniqueHarnesses = new Set<HostHarness>([this.harness, ...this.extraHarnesses.values()]);
    await Promise.allSettled([...uniqueHarnesses].map((h) => h.dispose?.()));
  }
}
