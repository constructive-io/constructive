// Transport-agnostic host bridge types for Constructive v2 machine clients.
// Pure TypeScript — zero React, Electron, or Node imports.

import type {
  TunnelHostFacts,
  TunnelHostKind,
  TunnelMachineStatus,
  TunnelWorkspaceFact
} from '@constructive-db/machine-protocol';

/** How much the agent may do without asking. */
export type PermissionMode = 'ask' | 'workspace' | 'full';

export type BuiltinHarnessId = 'pi' | 'antigravity' | 'claude' | 'codex';
export type HarnessId = BuiltinHarnessId | `acp:${string}` | (string & {});

/** Resume handle for a chat backed by an external native CLI harness. */
export interface ExternalSessionRef {
  harness: HarnessId;
  sessionId: string;
  hostMachineId?: string;
  updatedAt?: number;
}

export type HostKind = TunnelHostKind;
export type HostWorkspaceFact = TunnelWorkspaceFact;
export type HostFacts = TunnelHostFacts;
export type HostMachineStatus = TunnelMachineStatus;

export interface HostWorkspace {
  id: string;
  name: string;
  cwd: string;
  branch?: string;
  createdAt: number;
  updatedAt: number;
}

export interface HostChatSummary {
  id: string;
  workspaceId: string;
  title: string;
  status: 'idle' | 'running' | 'waiting_approval' | 'error';
  /** What the running turn failed on, while it waits to try again. */
  retrying?: string;
  createdAt: number;
  updatedAt: number;
  lastMessagePreview?: string;
  model?: { provider: string; id: string };
  /** Active harness runtime for this chat (e.g. 'pi', 'antigravity', 'claude', 'codex', 'acp:...'). */
  harness?: HarnessId;
  /** Persisted native external CLI session handle so sessions resume across daemon restarts. */
  externalSession?: ExternalSessionRef;
  thinkingLevel?: string;
  permissionMode?: PermissionMode;
  /** Thread the chat is synced to on the platform. */
  remoteId?: string;
  /** `false` when what is said and done in this chat stays on the machine. */
  contentSync?: false;
}

export interface HostCreateChatInput {
  workspaceId: string;
  /** A uuid the client made up. Sending it again gives the chat it already made. */
  id?: string;
  title?: string;
  permissionMode?: PermissionMode;
  /** `false` keeps what is said and done in this chat on the machine. A host that cannot do that answers 501. */
  contentSync?: boolean;
}

export interface HostMessage {
  id: string;
  /** Id the sending client made up, so it can match the echo to what it already shows. */
  clientMessageId?: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  thinking?: string;
  steered?: boolean;
  interrupted?: boolean;
  at: number;
  attachments?: Array<{ name: string; mimeType: string; size?: number }>;
}

export interface HostToolCall {
  id: string;
  turnId: string;
  name: string;
  input: unknown;
  status: 'running' | 'waiting_approval' | 'approved' | 'denied' | 'ok' | 'error' | 'aborted';
  output?: unknown;
  isError?: boolean;
  startedAt: number;
  endedAt?: number;
}

export interface HostApprovalRequest {
  id: string;
  chatId: string;
  toolCallId?: string;
  tool: string;
  title: string;
  message: string;
  input?: unknown;
  reason?: string;
  /**
   * What `allow_always` allows from then on in this chat: every command that starts with
   * these words, exactly this command, or files below this folder. Absent when the host
   * does not say, or when even that answer counts for this call only.
   */
  always?: {
    kind: 'prefix' | 'exact' | 'path';
    text: string;
    /** `script-unchecked`: the command runs a script the agent may change afterwards. */
    caveat?: 'script-unchecked';
  };
  /** True for step-up / interactive Desktop-only cards (e.g. plan_app, render_variants). */
  desktopOnly?: boolean;
  createdAt: number;
}

export type HostApprovalDecision = 'allow' | 'allow_always' | 'deny';

export type HostApprovalRefusalCode =
  | 'already_resolved'
  | 'not_found'
  | 'desktop_only'
  | 'cancelled'
  | 'epoch_mismatch'
  | 'input_mismatch';

export interface HostApprovalDecisionResult {
  resolved: boolean;
  code?: HostApprovalRefusalCode;
  priorDecision?: HostApprovalDecision;
  reason?: string;
}

export interface HostPromptInput {
  text: string;
  whenBusy?: 'queue' | 'steer';
  images?: Array<{ name: string; mimeType: string; base64: string }>;
  clientMessageId?: string;
}

export interface HostChatSnapshot {
  chat: HostChatSummary;
  messages: HostMessage[];
  tools: HostToolCall[];
  pendingApprovals: HostApprovalRequest[];
  activeTurnId: string | null;
  lastSeq: number;
  /** The host's clock when it read the chat, so a client on another clock can place the times in it. */
  now?: number;
  contextUsage?: { tokens: number; contextWindow: number; percent: number } | null;
  /** Present when rendering live streaming deltas in-flight before assistant_message settles. */
  streamingMessage?: { id: string; text: string; thinking: string } | null;
}

export interface HostOverview {
  hostId: string;
  facts: HostFacts;
  workspaces: HostWorkspace[];
  chats: HostChatSummary[];
  pendingApprovals: HostApprovalRequest[];
  lastSeq: number;
  activeTurns: number;
  defaultPermissionMode?: PermissionMode;
}

export type HostEventPayload =
  | { kind: 'turn_start'; chatId: string; turnId: string; promptId?: string }
  | { kind: 'user_message'; chatId: string; turnId: string; message: HostMessage }
  | { kind: 'text_delta'; chatId: string; turnId: string; messageId: string; delta: string }
  | { kind: 'thinking_delta'; chatId: string; turnId: string; messageId: string; delta: string }
  | { kind: 'assistant_message'; chatId: string; turnId: string; message: HostMessage }
  | { kind: 'steered'; chatId: string; turnId: string; message: HostMessage }
  | { kind: 'tool_call'; chatId: string; turnId: string; tool: HostToolCall }
  | {
      kind: 'tool_result';
      chatId: string;
      turnId: string;
      toolCallId: string;
      output: unknown;
      isError?: boolean;
      /** The turn was stopped when the call ended, so the call reads as stopped, not failed. */
      aborted?: true;
      endedAt: number;
    }
  | { kind: 'approval_requested'; chatId: string; approval: HostApprovalRequest }
  | {
      kind: 'approval_resolved';
      chatId: string;
      approvalId: string;
      toolCallId?: string;
      decision: HostApprovalDecision;
      resolvedBy?: string;
    }
  | {
      kind: 'turn_end';
      chatId: string;
      turnId: string;
      ok: boolean;
      interrupted?: boolean;
      error?: string;
      startedAt?: number;
      workedMs?: number;
      stopReason?: string;
      contextUsage?: { tokens: number; contextWindow: number; percent: number };
    }
  | { kind: 'workspaces_changed' }
  | { kind: 'chat_updated'; chat: HostChatSummary }
  | { kind: 'chat_deleted'; chatId: string }
  | { kind: 'permission_mode_changed'; chatId?: string; permissionMode: PermissionMode }
  | { kind: 'fs_changed'; workspaceId: string; cwd: string }
  | { kind: 'git_changed'; workspaceId: string; cwd: string };

export interface HostEvent {
  seq: number;
  ts: number;
  payload: HostEventPayload;
}

export interface FsDirEntry {
  name: string;
  relPath: string;
  kind: 'file' | 'dir' | 'symlink';
  size?: number;
}

export interface FsReadResult {
  relPath: string;
  binary: boolean;
  truncated: boolean;
  size: number;
  content: string;
}

export interface GitStatusEntry {
  path: string;
  index: string;
  workingTree: string;
}

export interface GitStatusResult {
  branch: string;
  ahead: number;
  behind: number;
  entries: GitStatusEntry[];
  dirty: boolean;
}

export interface HostModelInfo {
  provider: string;
  id: string;
  name: string;
  reasoning?: boolean;
  harness?: HarnessId;
  harnessName?: string;
  supportsImages?: boolean;
  contextWindow?: number;
}

export type BridgeConnectionState =
  | { status: 'connected'; viewerCount?: number; capabilities?: string[] }
  | { status: 'connecting'; attempt: number }
  | { status: 'offline'; reason?: string; readOnlyHistoryAvailable?: boolean }
  | { status: 'auth_error'; message: string }
  | { status: 'unsupported_capability'; missing: string[]; message: string };

export interface HostBridgeCapabilities {
  /** True only when talking directly to a local loopback host. */
  local: boolean;
}

/**
 * Unified client interface for driving a Constructive v2 machine host
 * (local loopback or remote via machine-relay) from Browser, Electron, or Node.
 */
export interface HostBridge {
  readonly machineId: string;
  readonly label: string;
  readonly capabilities: HostBridgeCapabilities;
  readonly connectionState: BridgeConnectionState;
  readonly lastSeq: number;

  getStatus(): Promise<HostMachineStatus>;
  getOverview(): Promise<HostOverview>;
  listWorkspaces(): Promise<HostWorkspace[]>;
  addWorkspace(input: { name?: string; cwd: string }): Promise<HostWorkspace>;
  /** Makes an empty project folder where the machine keeps its projects. */
  createWorkspace(input: { name: string }): Promise<HostWorkspace>;
  /** Clones a git repository there. Takes as long as the clone does. */
  cloneWorkspace(input: { url: string; name?: string }): Promise<HostWorkspace>;
  removeWorkspace(id: string): Promise<boolean>;

  listChats(workspaceId?: string): Promise<HostChatSummary[]>;
  createChat(input: HostCreateChatInput): Promise<HostChatSummary>;
  renameChat(chatId: string, title: string): Promise<HostChatSummary | null>;
  deleteChat(chatId: string): Promise<boolean>;
  getChatSnapshot(chatId: string): Promise<HostChatSnapshot | null>;

  prompt(
    chatId: string,
    input: HostPromptInput
  ): Promise<{ turnId: string; steered: boolean }>;
  steer(chatId: string, text: string): Promise<{ steered: boolean }>;
  interrupt(chatId: string): Promise<{ stopped: boolean }>;

  listApprovals(chatId?: string): Promise<HostApprovalRequest[]>;
  resolveApproval(
    approvalId: string,
    decision: HostApprovalDecision
  ): Promise<HostApprovalDecisionResult>;

  listModels(): Promise<HostModelInfo[]>;
  setModel(chatId: string, provider: string, id: string): Promise<{ ok: boolean }>;
  setThinkingLevel(chatId: string, level: string): Promise<{ ok: boolean }>;
  getDefaultPermissionMode(): Promise<PermissionMode>;
  setDefaultPermissionMode(mode: PermissionMode): Promise<{ permissionMode: PermissionMode }>;
  setChatPermissionMode(
    chatId: string,
    mode: PermissionMode
  ): Promise<{ permissionMode: PermissionMode }>;
  /**
   * Off keeps what is said and done from now on in this chat on the machine, for good. It
   * works at any time; on is refused with a 409 while a turn runs or waits.
   */
  setChatContentSync(chatId: string, enabled: boolean): Promise<HostChatSummary>;

  fsList(workspaceId: string, relPath?: string): Promise<FsDirEntry[]>;
  fsRead(workspaceId: string, relPath: string, maxBytes?: number): Promise<FsReadResult>;
  fsWrite(workspaceId: string, relPath: string, content: string): Promise<{ ok: boolean }>;
  fsSearch(workspaceId: string, query: string, limit?: number): Promise<string[]>;

  gitStatus(workspaceId: string): Promise<GitStatusResult>;
  gitDiff(workspaceId: string, relPath?: string, staged?: boolean): Promise<{ diff: string }>;
  gitStage(workspaceId: string, paths: string[]): Promise<{ ok: boolean }>;
  gitUnstage(workspaceId: string, paths: string[]): Promise<{ ok: boolean }>;
  gitCommit(workspaceId: string, message: string): Promise<{ sha: string }>;
  gitLog(
    workspaceId: string,
    limit?: number
  ): Promise<Array<{ sha: string; subject: string; author: string; date: string }>>;

  onEvent(listener: (event: HostEvent) => void): () => void;
  onGap(listener: () => void): () => void;
  onConnectionChange(listener: (state: BridgeConnectionState) => void): () => void;

  /** Start streaming & auto-reconnect loop. */
  connect(): void;
  /** Notify visibility/sleep change (true parks retries; false wakes immediately). */
  setHidden(hidden: boolean): void;
  /** Immediately probe liveness & catch up from `lastSeq`. */
  wake(): void;
  /** Cleanly disconnect stream and timers. */
  dispose(): void;
}
