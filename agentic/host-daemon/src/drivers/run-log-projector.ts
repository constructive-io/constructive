// Pi v3-compatible session & run-log projector for external native CLI harnesses.
//
// Projects native driver turns, streaming deltas, tool executions, approvals,
// steers, stops, and external session handles into the exact Pi v3 JSONL entry
// schema consumed by `apps/desktop/src/main/session/history.ts` (`readChatSnapshot`),
// `packages/core/src/chat/run-log-fold.ts` (`foldRunLogHistory`), and
// `@agentic-kit/run-log` (`fitRunLogEntry`).

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import type { ChatImageInput, ExternalSessionRef } from '../contracts.js';
import { STEER_ENTRY_TYPE, type SteerEntryData } from '../contracts.js';
import { STOP_ENTRY_TYPE, type StopEntryData } from '../contracts.js';
import {
  HARNESS_SESSION_ENTRY_TYPE,
  type HarnessId,
  type HarnessSessionEntryData,
  isDesktopOnlyTool,
  isHarnessId,
  type ToolApproval,
} from '../contracts.js';
import type {
  DriverApprovalDecision,
  DriverApprovalRequest,
  DriverTurnCallbacks,
  DriverTurnResult,
  DriverUsage,
} from './types.js';

export const APPROVAL_REQUEST_ENTRY_TYPE = 'constructive.approval.request';
export const APPROVAL_RESOLUTION_ENTRY_TYPE = 'constructive.approval.resolution';

export type ProjectedSessionHeader = {
  type: 'session';
  version: 3;
  id: string;
  timestamp: string;
  cwd: string;
};

export type ProjectedTextBlock = { type: 'text'; text: string };
export type ProjectedImageBlock = { type: 'image'; data: string; mimeType: string };
export type ProjectedThinkingBlock = { type: 'thinking'; thinking: string };
export type ProjectedToolCallBlock = {
  type: 'toolCall';
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type ProjectedUserContentBlock = ProjectedTextBlock | ProjectedImageBlock;
export type ProjectedAssistantContentBlock =
  | ProjectedThinkingBlock
  | ProjectedTextBlock
  | ProjectedToolCallBlock;

export type ProjectedUsage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  reasoning?: number;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
};

export type ProjectedUserMessage = {
  role: 'user';
  content: ProjectedUserContentBlock[];
  timestamp: number;
};

export type ProjectedAssistantStopReason =
  | 'stop'
  | 'length'
  | 'toolUse'
  | 'aborted'
  | 'error'
  | 'refusal';

export type ProjectedAssistantMessage = {
  role: 'assistant';
  content: ProjectedAssistantContentBlock[];
  api?: string;
  provider?: string;
  model?: string;
  usage?: ProjectedUsage;
  stopReason: ProjectedAssistantStopReason;
  errorMessage?: string;
  timestamp: number;
};

export type ProjectedToolResultMessage = {
  role: 'toolResult';
  toolCallId: string;
  toolName: string;
  content: ProjectedUserContentBlock[];
  details?: unknown;
  isError: boolean;
  timestamp: number;
};

export type ProjectedApprovalRequestMessage = {
  role: 'custom';
  customType: typeof APPROVAL_REQUEST_ENTRY_TYPE;
  content: string;
  display: true;
  details: { toolCallId: string; toolName?: string; reason?: string; desktopOnly?: boolean };
  timestamp: number;
};

export type ProjectedApprovalResolutionMessage = {
  role: 'custom';
  customType: typeof APPROVAL_RESOLUTION_ENTRY_TYPE;
  content: ToolApproval;
  display: true;
  details: {
    toolCallId: string;
    outcome: ToolApproval;
    decision: 'approved' | 'rejected';
    reason?: string;
    stopped?: boolean;
    actorId?: string;
  };
  timestamp: number;
};

export type ProjectedMessage =
  | ProjectedUserMessage
  | ProjectedAssistantMessage
  | ProjectedToolResultMessage
  | ProjectedApprovalRequestMessage
  | ProjectedApprovalResolutionMessage;

export type ProjectedMessageEntry<TMessage extends ProjectedMessage = ProjectedMessage> = {
  type: 'message';
  id: string;
  parentId: string | null;
  timestamp: string;
  message: TMessage;
};

export type ProjectedCustomEntry<TData = unknown> = {
  type: 'custom';
  id: string;
  parentId: string | null;
  timestamp: string;
  customType: string;
  data?: TData;
};

export type ProjectedCompactionEntry = {
  type: 'compaction';
  id: string;
  parentId: string | null;
  timestamp: string;
  summary: string;
  firstKeptEntryId?: string;
  tokensBefore?: number;
};

export type ProjectedBranchSummaryEntry = {
  type: 'branch_summary';
  id: string;
  parentId: string | null;
  timestamp: string;
  summary: string;
  fromId?: string;
};

export type ProjectedSessionEntry =
  | ProjectedSessionHeader
  | ProjectedMessageEntry
  | ProjectedCustomEntry
  | ProjectedCompactionEntry
  | ProjectedBranchSummaryEntry;

export type ProjectedToolCallInput = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type AssistantTurnRecordInput = {
  text?: string;
  thinking?: string;
  toolCalls?: readonly ProjectedToolCallInput[];
  usage?: DriverUsage;
  stopReason?: ProjectedAssistantStopReason;
  errorMessage?: string;
  provider?: string;
  model?: string;
  api?: string;
  startedAt?: number;
  timestamp?: number;
};

export type ToolResultRecordInput = {
  toolCallId: string;
  toolName: string;
  output: unknown;
  details?: unknown;
  isError?: boolean;
  timestamp?: number;
};

export type ApprovalRequestRecordInput = {
  toolCallId: string;
  prompt: string;
  toolName?: string;
  reason?: string;
  desktopOnly?: boolean;
  timestamp?: number;
};

export type ApprovalResolutionRecordInput = {
  toolCallId: string;
  outcome: ToolApproval;
  reason?: string;
  actorId?: string;
  timestamp?: number;
};

export type RunLogProjectorOptions = {
  /** Optional `.jsonl` path to append every projected entry to immediately. */
  filePath?: string;
  /** Optional session ID (defaults to a random UUID). */
  sessionId?: string;
  /** Optional sink notified on every emitted entry (e.g. `RunLogWriter` / `BackgroundSyncMirror`). */
  onEntry?: (entry: ProjectedSessionEntry) => void | Promise<void>;
  /** Optional error handler for async `onEntry` sink rejections. */
  onSinkError?: (error: unknown, entry: ProjectedSessionEntry) => void;
  /** Injectable clock for deterministic tests (defaults to `Date.now`). */
  now?: () => number;
  /** Injectable entry ID generator for deterministic tests. */
  idGenerator?: () => string;
};

export type LoadedSessionState = {
  header?: ProjectedSessionHeader;
  entries: ProjectedSessionEntry[];
  lastEntryId: string | null;
  harnessSession?: HarnessSessionEntryData;
};

function defaultEntryId(): string {
  return crypto.randomBytes(6).toString('hex');
}

function toIsoTimestamp(ms: number): string {
  return new Date(ms).toISOString();
}

export function mapDriverUsage(usage: DriverUsage): ProjectedUsage {
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheWrite = usage.cacheWriteTokens ?? 0;
  const totalTokens =
    usage.totalTokens ?? usage.inputTokens + usage.outputTokens + cacheRead + cacheWrite;
  return {
    input: usage.inputTokens,
    output: usage.outputTokens,
    cacheRead,
    cacheWrite,
    totalTokens,
    ...(usage.thinkingTokens !== undefined ? { reasoning: usage.thinkingTokens } : {}),
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: usage.costUsd ?? 0,
    },
  };
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function isContentBlock(value: unknown): value is ProjectedUserContentBlock {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.type === 'text' && typeof obj.text === 'string') return true;
  if (obj.type === 'image' && typeof obj.data === 'string' && typeof obj.mimeType === 'string') {
    return true;
  }
  return false;
}

function unwrapMcpDetails(details: unknown): unknown {
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const record = details as Record<string, unknown>;
    if (Array.isArray(record.content) && record.structuredContent !== undefined) {
      return record.structuredContent;
    }
  }
  return details;
}

export function normalizeToolOutput(
  output: unknown,
  details?: unknown,
): { content: ProjectedUserContentBlock[]; details?: unknown } {
  const unwrappedDetails = unwrapMcpDetails(details);
  if (typeof output === 'string') {
    return {
      content: [{ type: 'text', text: output }],
      ...(unwrappedDetails !== undefined ? { details: unwrappedDetails } : {}),
    };
  }
  if (Array.isArray(output) && output.length > 0 && output.every(isContentBlock)) {
    return {
      content: output.map((block) =>
        block.type === 'text'
          ? { type: 'text', text: block.text }
          : { type: 'image', data: block.data, mimeType: block.mimeType },
      ),
      ...(unwrappedDetails !== undefined ? { details: unwrappedDetails } : {}),
    };
  }
  if (output && typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    if (Array.isArray(record.content) && record.content.every(isContentBlock)) {
      const resolvedDetails =
        unwrappedDetails !== undefined
          ? unwrappedDetails
          : record.structuredContent !== undefined
            ? record.structuredContent
            : undefined;
      return {
        content:
          record.content.length > 0
            ? record.content.map((block) =>
              block.type === 'text'
                ? { type: 'text', text: block.text }
                : { type: 'image', data: block.data, mimeType: block.mimeType },
            )
            : [{ type: 'text', text: '' }],
        ...(resolvedDetails !== undefined ? { details: resolvedDetails } : {}),
      };
    }
  }
  if (output === undefined || output === null) {
    return {
      content: [{ type: 'text', text: '' }],
      ...(unwrappedDetails !== undefined ? { details: unwrappedDetails } : {}),
    };
  }
  return {
    content: [{ type: 'text', text: safeJsonStringify(output) }],
    ...(unwrappedDetails !== undefined ? { details: unwrappedDetails } : {}),
  };
}

function normalizeArguments(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return { ...(input as Record<string, unknown>) };
  }
  if (input === undefined) return {};
  return { value: input };
}

export function isHarnessSessionData(value: unknown): value is HarnessSessionEntryData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return (
    isHarnessId(data.harness) &&
    typeof data.nativeSessionId === 'string' &&
    data.nativeSessionId.length > 0 &&
    typeof data.updatedAt === 'number' &&
    Number.isFinite(data.updatedAt)
  );
}

/** Extract the newest `constructive.harness.session` metadata from a Pi v3 entry list. */
export function extractLatestHarnessSession(
  entries: readonly unknown[],
): HarnessSessionEntryData | undefined {
  let latest: HarnessSessionEntryData | undefined;
  for (const raw of entries) {
    const entry = raw as { type?: unknown; customType?: unknown; data?: unknown } | null;
    if (
      entry?.type === 'custom' &&
      entry.customType === HARNESS_SESSION_ENTRY_TYPE &&
      isHarnessSessionData(entry.data)
    ) {
      latest = { ...entry.data };
    }
  }
  return latest;
}

/** Parse a Pi v3 JSONL session string into entries, skipping malformed trailing lines. */
export function parseSessionJsonl(content: string): LoadedSessionState {
  const entries: ProjectedSessionEntry[] = [];
  let header: ProjectedSessionHeader | undefined;
  let lastEntryId: string | null = null;
  let harnessSession: HarnessSessionEntryData | undefined;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
    const obj = parsed as Record<string, unknown>;
    if (obj.type === 'session' && obj.version === 3 && typeof obj.id === 'string') {
      const sessionHeader: ProjectedSessionHeader = {
        type: 'session',
        version: 3,
        id: obj.id,
        timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : new Date().toISOString(),
        cwd: typeof obj.cwd === 'string' ? obj.cwd : '',
      };
      header = sessionHeader;
      entries.push(sessionHeader);
      continue;
    }
    const entry = obj as ProjectedSessionEntry;
    entries.push(entry);
    if (typeof obj.id === 'string' && obj.id.length > 0) {
      lastEntryId = obj.id;
    }
    if (
      obj.type === 'custom' &&
      obj.customType === HARNESS_SESSION_ENTRY_TYPE &&
      isHarnessSessionData(obj.data)
    ) {
      harnessSession = { ...obj.data };
    }
  }

  return {
    ...(header ? { header } : {}),
    entries,
    lastEntryId,
    ...(harnessSession ? { harnessSession } : {}),
  };
}

export class RunLogProjector {
  private readonly filePath: string | undefined;
  private readonly onEntry: ((entry: ProjectedSessionEntry) => void | Promise<void>) | undefined;
  private readonly onSinkError:
    | ((error: unknown, entry: ProjectedSessionEntry) => void)
    | undefined;
  private readonly now: () => number;
  private readonly idGenerator: () => string;

  private sessionId: string;
  private header: ProjectedSessionHeader | undefined;
  private entries: ProjectedSessionEntry[] = [];
  private lastEntryId: string | null = null;
  private latestHarnessSession: HarnessSessionEntryData | undefined;
  private ensuredDir = false;
  private sinkChain: Promise<void> = Promise.resolve();

  constructor(opts: RunLogProjectorOptions = {}) {
    this.filePath = opts.filePath;
    this.onEntry = opts.onEntry;
    this.onSinkError = opts.onSinkError;
    this.now = opts.now ?? Date.now;
    this.idGenerator = opts.idGenerator ?? defaultEntryId;
    this.sessionId = opts.sessionId ?? crypto.randomUUID();
  }

  static async fromFile(
    filePath: string,
    opts: Omit<RunLogProjectorOptions, 'filePath'> = {},
  ): Promise<RunLogProjector> {
    const projector = new RunLogProjector({ ...opts, filePath });
    await projector.loadFromFile(filePath);
    return projector;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  hasHeader(): boolean {
    return this.header !== undefined;
  }

  getLastEntryId(): string | null {
    return this.lastEntryId;
  }

  getLatestHarnessSession(): HarnessSessionEntryData | undefined {
    return this.latestHarnessSession ? { ...this.latestHarnessSession } : undefined;
  }

  getExternalSessionRef(): ExternalSessionRef | undefined {
    if (!this.latestHarnessSession) return undefined;
    return {
      harness: this.latestHarnessSession.harness,
      sessionId: this.latestHarnessSession.nativeSessionId,
      ...(this.latestHarnessSession.hostMachineId !== undefined
        ? { hostMachineId: this.latestHarnessSession.hostMachineId }
        : {}),
      ...(this.latestHarnessSession.cwd !== undefined ? { cwd: this.latestHarnessSession.cwd } : {}),
      updatedAt: this.latestHarnessSession.updatedAt,
    };
  }

  getEntries(): ProjectedSessionEntry[] {
    return this.entries.slice();
  }

  /** Wait for any asynchronous `onEntry` sink callbacks to finish. */
  async flush(): Promise<void> {
    await this.sinkChain;
  }

  /**
   * Read an existing Pi v3 JSONL file, restoring `entries`, `sessionId`,
   * the `parentId` chain tip, and the latest `HarnessSessionEntryData`.
   */
  async loadFromFile(filePath = this.filePath): Promise<LoadedSessionState> {
    if (!filePath) {
      throw new Error('RunLogProjector.loadFromFile requires a filePath');
    }
    let content: string;
    try {
      content = await fsp.readFile(filePath, 'utf-8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') {
        return { entries: [], lastEntryId: null };
      }
      throw err;
    }
    const loaded = parseSessionJsonl(content);
    this.entries = loaded.entries.slice();
    this.header = loaded.header;
    if (loaded.header) {
      this.sessionId = loaded.header.id;
    }
    this.lastEntryId = loaded.lastEntryId;
    this.latestHarnessSession = loaded.harnessSession ? { ...loaded.harnessSession } : undefined;
    return loaded;
  }

  recordSessionHeader(
    cwd: string,
    opts?: { id?: string; timestamp?: number; force?: boolean },
  ): ProjectedSessionHeader {
    if (this.header && !opts?.force) {
      return this.header;
    }
    const id = opts?.id ?? this.sessionId;
    this.sessionId = id;
    const ts = opts?.timestamp ?? this.now();
    const header: ProjectedSessionHeader = {
      type: 'session',
      version: 3,
      id,
      timestamp: toIsoTimestamp(ts),
      cwd,
    };
    this.header = header;
    this.emit(header, false);
    return header;
  }

  recordHarnessSession(
    data: HarnessSessionEntryData,
    timestamp?: number,
  ): ProjectedCustomEntry<HarnessSessionEntryData> {
    const ts = timestamp ?? data.updatedAt ?? this.now();
    const copy: HarnessSessionEntryData = { ...data };
    const entry: ProjectedCustomEntry<HarnessSessionEntryData> = {
      type: 'custom',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      customType: HARNESS_SESSION_ENTRY_TYPE,
      data: copy,
    };
    this.latestHarnessSession = copy;
    this.emit(entry, true);
    return entry;
  }

  recordUserPrompt(
    text: string,
    images?: readonly ChatImageInput[],
    timestamp?: number,
  ): ProjectedMessageEntry<ProjectedUserMessage> {
    const ts = timestamp ?? this.now();
    const content: ProjectedUserContentBlock[] = [{ type: 'text', text }];
    if (images && images.length > 0) {
      for (const img of images) {
        content.push({ type: 'image', data: img.data, mimeType: img.mimeType });
      }
    }
    const entry: ProjectedMessageEntry<ProjectedUserMessage> = {
      type: 'message',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      message: {
        role: 'user',
        content,
        timestamp: ts,
      },
    };
    this.emit(entry, true);
    return entry;
  }

  recordSteer(
    text: string,
    timestamp?: number,
  ): {
    userEntry: ProjectedMessageEntry<ProjectedUserMessage>;
    steerEntry: ProjectedCustomEntry<SteerEntryData & { text: string }>;
  } {
    const ts = timestamp ?? this.now();
    const userEntry = this.recordUserPrompt(text, undefined, ts);
    const steerEntry: ProjectedCustomEntry<SteerEntryData & { text: string }> = {
      type: 'custom',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      customType: STEER_ENTRY_TYPE,
      data: { timestamp: ts, text },
    };
    this.emit(steerEntry, true);
    return { userEntry, steerEntry };
  }

  recordAssistantTurn(
    input: AssistantTurnRecordInput,
  ): ProjectedMessageEntry<ProjectedAssistantMessage> {
    const writeTs = input.timestamp ?? this.now();
    const messageTs = input.startedAt ?? writeTs;
    const content: ProjectedAssistantContentBlock[] = [];
    if (input.thinking && input.thinking.length > 0) {
      content.push({ type: 'thinking', thinking: input.thinking });
    }
    if (input.text && input.text.length > 0) {
      content.push({ type: 'text', text: input.text });
    }
    if (input.toolCalls && input.toolCalls.length > 0) {
      for (const call of input.toolCalls) {
        content.push({
          type: 'toolCall',
          id: call.id,
          name: call.name,
          arguments: normalizeArguments(call.arguments),
        });
      }
    }
    const stopReason: ProjectedAssistantStopReason =
      input.stopReason ?? (input.toolCalls && input.toolCalls.length > 0 ? 'toolUse' : 'stop');
    const message: ProjectedAssistantMessage = {
      role: 'assistant',
      content,
      ...(input.api !== undefined ? { api: input.api } : {}),
      ...(input.provider !== undefined ? { provider: input.provider } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.usage !== undefined ? { usage: mapDriverUsage(input.usage) } : {}),
      stopReason,
      ...(input.errorMessage !== undefined ? { errorMessage: input.errorMessage } : {}),
      timestamp: messageTs,
    };
    const entry: ProjectedMessageEntry<ProjectedAssistantMessage> = {
      type: 'message',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(writeTs),
      message,
    };
    this.emit(entry, true);
    return entry;
  }

  recordToolResult(
    input: ToolResultRecordInput,
  ): ProjectedMessageEntry<ProjectedToolResultMessage> {
    const ts = input.timestamp ?? this.now();
    const normalized = normalizeToolOutput(input.output, input.details);
    const message: ProjectedToolResultMessage = {
      role: 'toolResult',
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      content: normalized.content,
      ...(normalized.details !== undefined ? { details: normalized.details } : {}),
      isError: Boolean(input.isError),
      timestamp: ts,
    };
    const entry: ProjectedMessageEntry<ProjectedToolResultMessage> = {
      type: 'message',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      message,
    };
    this.emit(entry, true);
    return entry;
  }

  recordApprovalRequest(
    input: ApprovalRequestRecordInput,
  ): ProjectedMessageEntry<ProjectedApprovalRequestMessage> {
    const ts = input.timestamp ?? this.now();
    const entry: ProjectedMessageEntry<ProjectedApprovalRequestMessage> = {
      type: 'message',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      message: {
        role: 'custom',
        customType: APPROVAL_REQUEST_ENTRY_TYPE,
        content: input.prompt,
        display: true,
        details: {
          toolCallId: input.toolCallId,
          ...(input.toolName ? { toolName: input.toolName } : {}),
          ...(input.reason ? { reason: input.reason } : {}),
          ...(input.desktopOnly !== undefined ? { desktopOnly: input.desktopOnly } : {}),
        },
        timestamp: ts,
      },
    };
    this.emit(entry, true);
    return entry;
  }

  recordApprovalResolution(
    input: ApprovalResolutionRecordInput,
  ): ProjectedMessageEntry<ProjectedApprovalResolutionMessage> {
    const ts = input.timestamp ?? this.now();
    const entry: ProjectedMessageEntry<ProjectedApprovalResolutionMessage> = {
      type: 'message',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      message: {
        role: 'custom',
        customType: APPROVAL_RESOLUTION_ENTRY_TYPE,
        content: input.outcome,
        display: true,
        details: {
          toolCallId: input.toolCallId,
          outcome: input.outcome,
          // `@agentic-kit/run-log` and `run-log-gate` accept only approved/rejected here.
          decision: input.outcome === 'approved' ? 'approved' : 'rejected',
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.outcome === 'stopped' ? { stopped: true } : {}),
          ...(input.actorId !== undefined ? { actorId: input.actorId } : {}),
        },
        timestamp: ts,
      },
    };
    this.emit(entry, true);
    return entry;
  }

  recordStop(timestamp?: number): ProjectedCustomEntry<StopEntryData> {
    const ts = timestamp ?? this.now();
    const entry: ProjectedCustomEntry<StopEntryData> = {
      type: 'custom',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      customType: STOP_ENTRY_TYPE,
      data: { at: ts },
    };
    this.emit(entry, true);
    return entry;
  }

  recordCustomEntry<T = unknown>(
    customType: string,
    data?: T,
    timestamp?: number,
  ): ProjectedCustomEntry<T> {
    const ts = timestamp ?? this.now();
    const entry: ProjectedCustomEntry<T> = {
      type: 'custom',
      id: this.nextId(),
      parentId: this.lastEntryId,
      timestamp: toIsoTimestamp(ts),
      customType,
      ...(data !== undefined ? { data } : {}),
    };
    this.emit(entry, true);
    return entry;
  }

  private nextId(): string {
    return this.idGenerator();
  }

  private emit(entry: ProjectedSessionEntry, advanceParent: boolean): void {
    const serialized = this.filePath ? `${JSON.stringify(entry)}\n` : undefined;
    if (this.filePath && serialized !== undefined) {
      if (!this.ensuredDir) {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        // Ensure a prior crash-truncated JSONL file ends with a newline before appending.
        try {
          const stat = fs.statSync(this.filePath);
          if (stat.size > 0) {
            const fd = fs.openSync(this.filePath, 'r');
            try {
              const tail = Buffer.alloc(1);
              fs.readSync(fd, tail, 0, 1, stat.size - 1);
              if (tail[0] !== 0x0a) {
                fs.appendFileSync(this.filePath, '\n', 'utf-8');
              }
            } finally {
              fs.closeSync(fd);
            }
          }
        } catch {
          // File does not exist yet; appendFileSync will create it.
        }
        this.ensuredDir = true;
      }
      fs.appendFileSync(this.filePath, serialized, 'utf-8');
    }
    this.entries.push(entry);
    if (advanceParent && entry.type !== 'session') {
      this.lastEntryId = entry.id;
    }
    if (this.onEntry) {
      const sink = this.onEntry;
      this.sinkChain = this.sinkChain.then(async () => {
        try {
          await sink(entry);
        } catch (err) {
          this.onSinkError?.(err, entry);
        }
      });
    }
  }
}

export type TurnProjectorOptions = {
  downstream?: DriverTurnCallbacks;
  provider?: string;
  model?: string;
  api?: string;
  hostMachineId?: string;
  cwd?: string;
  handoffFrom?: HarnessId;
  actorId?: string;
  now?: () => number;
};

export type TurnProjectorCallbacks = DriverTurnCallbacks & {
  /** Update the buffered tool call name when a late canonical name is learned before flush. */
  refineToolName(toolCallId: string, toolName: string): void;
  /** Flush any buffered assistant text/thinking/tool calls as a `toolUse` entry. */
  flushPendingAssistant(): void;
  /** Flush any remaining buffered assistant output & usage at the end of a turn. */
  finalize(result?: DriverTurnResult): ProjectedMessageEntry<ProjectedAssistantMessage> | null;
};

function formatApprovalPrompt(req: DriverApprovalRequest): string {
  const detail = [req.title, req.description]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' — ');
  if (!detail || detail === req.toolName) {
    return `${req.toolName} needs approval`;
  }
  return `${req.toolName}: ${detail}`;
}

function mergeResultDetails(details: unknown, diff?: string): unknown {
  if (!diff) return details;
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    return { ...(details as Record<string, unknown>), diff };
  }
  if (details === undefined) return { diff };
  return { value: details, diff };
}

/**
 * Wrap downstream `DriverTurnCallbacks` so every delta, tool call, tool result,
 * approval request/resolution, usage report, and external session handle is
 * automatically projected into Pi v3 entries on `projector`.
 */
export function createTurnProjectorCallbacks(
  projector: RunLogProjector,
  opts: TurnProjectorOptions = {},
): TurnProjectorCallbacks {
  const now = opts.now ?? Date.now;
  const downstream = opts.downstream;

  let pendingThinking = '';
  let pendingText = '';
  let pendingToolCalls: ProjectedToolCallInput[] = [];
  let segmentStartedAt: number | undefined;
  let latestUsage: DriverUsage | undefined;
  let lastRecordedRefKey: string | undefined;
  let streamedAnyText = false;
  let streamedAnyThinking = false;
  const toolNamesById = new Map<string, string>();

  const markSegmentStart = () => {
    if (segmentStartedAt === undefined) {
      segmentStartedAt = now();
    }
  };

  const recordSessionRefOnce = (ref: ExternalSessionRef) => {
    const cwd = ref.cwd ?? opts.cwd;
    const key = `${ref.harness}:${ref.sessionId}:${ref.hostMachineId ?? opts.hostMachineId ?? ''}:${cwd ?? ''}`;
    if (key === lastRecordedRefKey) return;
    lastRecordedRefKey = key;
    projector.recordHarnessSession({
      harness: ref.harness,
      nativeSessionId: ref.sessionId,
      ...((ref.hostMachineId ?? opts.hostMachineId)
        ? { hostMachineId: ref.hostMachineId ?? opts.hostMachineId }
        : {}),
      ...(cwd ? { cwd } : {}),
      ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
      ...(opts.model !== undefined ? { model: opts.model } : {}),
      ...(opts.handoffFrom !== undefined ? { handoffFrom: opts.handoffFrom } : {}),
      updatedAt: ref.updatedAt ?? now(),
    });
  };

  const flushBufferedAssistant = (
    stopReason: ProjectedAssistantStopReason,
    extra?: {
      fallbackText?: string;
      fallbackThinking?: string;
      usage?: DriverUsage;
      errorMessage?: string;
      forceIfEmpty?: boolean;
    },
  ): ProjectedMessageEntry<ProjectedAssistantMessage> | null => {
    const text = pendingText.length > 0 ? pendingText : (extra?.fallbackText ?? '');
    const thinking = pendingThinking.length > 0 ? pendingThinking : (extra?.fallbackThinking ?? '');
    const toolCalls = pendingToolCalls;
    const usage = extra?.usage ?? latestUsage;
    const hasContent = text.length > 0 || thinking.length > 0 || toolCalls.length > 0;
    if (!hasContent && !extra?.forceIfEmpty) {
      return null;
    }

    const startedAt = segmentStartedAt;
    pendingText = '';
    pendingThinking = '';
    pendingToolCalls = [];
    segmentStartedAt = undefined;
    latestUsage = undefined;

    return projector.recordAssistantTurn({
      ...(text ? { text } : {}),
      ...(thinking ? { thinking } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(usage !== undefined ? { usage } : {}),
      stopReason,
      ...(extra?.errorMessage !== undefined ? { errorMessage: extra.errorMessage } : {}),
      ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
      ...(opts.model !== undefined ? { model: opts.model } : {}),
      ...(opts.api !== undefined ? { api: opts.api } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      timestamp: now(),
    });
  };

  const refineToolName = (toolCallId: string, toolName: string): void => {
    if (!toolName || toolName === 'tool' || toolName === 'other') return;
    toolNamesById.set(toolCallId, toolName);
    for (const tc of pendingToolCalls) {
      if (tc.id === toolCallId) {
        tc.name = toolName;
      }
    }
  };

  const flushPendingAssistant = (): void => {
    if (pendingToolCalls.length > 0 || pendingText.length > 0 || pendingThinking.length > 0) {
      flushBufferedAssistant('toolUse');
    }
  };

  return {
    onThinkingDelta(delta: string) {
      markSegmentStart();
      if (delta.length > 0) streamedAnyThinking = true;
      pendingThinking += delta;
      downstream?.onThinkingDelta(delta);
    },

    onTextDelta(delta: string) {
      markSegmentStart();
      if (delta.length > 0) streamedAnyText = true;
      pendingText += delta;
      downstream?.onTextDelta(delta);
    },

    onToolStart(tool: { id: string; name: string; input: unknown }) {
      markSegmentStart();
      toolNamesById.set(tool.id, tool.name);
      pendingToolCalls.push({
        id: tool.id,
        name: tool.name,
        arguments: normalizeArguments(tool.input),
      });
      downstream?.onToolStart(tool);
    },

    onToolUpdate(update: { id: string; name: string; partialResult: unknown }) {
      if (update.name && update.name !== 'tool' && update.name !== 'other') {
        refineToolName(update.id, update.name);
      } else if (!toolNamesById.has(update.id) && update.name) {
        toolNamesById.set(update.id, update.name);
      }
      downstream?.onToolUpdate?.(update);
    },

    onToolEnd(result) {
      const concreteEndName =
        result.name && result.name !== 'tool' && result.name !== 'other' ? result.name : undefined;
      if (concreteEndName) {
        refineToolName(result.id, concreteEndName);
      }
      // Flush any buffered assistant text/thinking/tool calls before emitting toolResult.
      flushPendingAssistant();
      const toolName = concreteEndName ?? toolNamesById.get(result.id) ?? result.name ?? 'tool';
      projector.recordToolResult({
        toolCallId: result.id,
        toolName,
        output: result.output,
        details: mergeResultDetails(result.details, result.diff),
        isError: Boolean(result.isError),
        timestamp: now(),
      });
      downstream?.onToolEnd(result);
    },

    onDiff(diff: { path?: string; unifiedDiff: string }) {
      downstream?.onDiff?.(diff);
    },

    onContextUsage(usage) {
      downstream?.onContextUsage?.(usage);
    },

    onUsage(usage: DriverUsage) {
      latestUsage = usage;
      downstream?.onUsage?.(usage);
    },

    onSessionRef(ref: ExternalSessionRef) {
      recordSessionRefOnce(ref);
      downstream?.onSessionRef?.(ref);
    },

    async requestApproval(req: DriverApprovalRequest): Promise<DriverApprovalDecision> {
      // Ensure any pending toolCall block lands in the log before the approval request.
      flushPendingAssistant();
      const toolCallId = req.toolCallId ?? req.requestId;
      toolNamesById.set(toolCallId, req.toolName);
      projector.recordApprovalRequest({
        toolCallId,
        prompt: formatApprovalPrompt(req),
        toolName: req.toolName,
        reason: req.description,
        desktopOnly: req.desktopOnly ?? isDesktopOnlyTool(req.toolName),
        timestamp: now(),
      });

      const decision: DriverApprovalDecision = downstream
        ? await downstream.requestApproval(req)
        : { approved: false, reason: 'No approval handler configured' };

      projector.recordApprovalResolution({
        toolCallId,
        outcome: decision.stopped ? 'stopped' : decision.approved ? 'approved' : 'rejected',
        ...(decision.reason !== undefined ? { reason: decision.reason } : {}),
        ...(opts.actorId !== undefined ? { actorId: opts.actorId } : {}),
        timestamp: now(),
      });
      return decision;
    },

    refineToolName,
    flushPendingAssistant,

    finalize(result?: DriverTurnResult): ProjectedMessageEntry<ProjectedAssistantMessage> | null {
      if (result?.externalSession) {
        recordSessionRefOnce(result.externalSession);
      }
      const stopReason: ProjectedAssistantStopReason =
        result?.stopReason ?? (pendingToolCalls.length > 0 ? 'toolUse' : 'stop');
      const forceIfEmpty =
        result?.stopReason === 'error' ||
        result?.stopReason === 'aborted' ||
        result?.stopReason === 'refusal' ||
        result?.errorMessage !== undefined;
      return flushBufferedAssistant(stopReason, {
        fallbackText: streamedAnyText ? undefined : result?.finalText,
        fallbackThinking: streamedAnyThinking ? undefined : result?.finalThinking,
        usage: result?.usage,
        errorMessage: result?.errorMessage,
        forceIfEmpty,
      });
    },
  };
}
