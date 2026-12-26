// Host Daemon controller, event-log, and transport contracts.
// Shared wire types live canonically in `@constructive-db/machine-client` and are
// re-exported here so Electron Desktop, Web/PWA, and the headless daemon
// agree on a single definition.

import type {
  FsDirEntry,
  FsReadResult,
  GitStatusEntry,
  GitStatusResult,
  HostApprovalDecision,
  HostApprovalDecisionResult,
  HostApprovalRefusalCode,
  HostApprovalRequest,
  HostChatSnapshot,
  HostChatSummary,
  HostCreateChatInput,
  HostEvent,
  HostEventPayload,
  HostFacts,
  HostKind,
  HostMessage,
  HostModelInfo,
  HostOverview,
  HostPromptInput,
  HostToolCall,
  HostWorkspace,
} from '@constructive-db/machine-client';

import type { HarnessId, PermissionMode } from './contracts.js';

export type {
  HostApprovalRefusalCode as ApprovalRefusalCode,
  FsDirEntry,
  FsReadResult,
  GitStatusEntry,
  GitStatusResult,
  HostApprovalDecision,
  HostApprovalRequest,
  HostChatSnapshot,
  HostChatSummary,
  HostCreateChatInput,
  HostEvent,
  HostEventPayload,
  HostFacts,
  HostKind,
  HostMessage,
  HostModelInfo,
  HostOverview,
  HostToolCall,
  HostWorkspace,
};

export type HostApprovalDecideResult =
  | { resolved: true }
  | {
      resolved: false;
      code: HostApprovalRefusalCode;
      priorDecision?: HostApprovalDecision;
      reason: string;
    };

/** What a controller answers. `HostEngine` always names the `code`; other controllers may only give a reason. */
export type HostApprovalResolveResult = HostApprovalDecisionResult;

export interface PromptInput extends HostPromptInput {
  clientId?: string;
}

/**
 * The unified controller contract implemented by BOTH:
 *  1. Standalone `HostEngine` (headless CLI / tests)
 *  2. Electron Desktop adapter (bridging live `SessionPool`, `ProjectStore`,
 *     `ChatStore`, `confirmQueue`, `fs`, `git`, `models` directly!)
 */
export interface HostController {
  getOverview(): Promise<HostOverview>;
  getFacts(): Promise<HostFacts>;
  listWorkspaces(): Promise<HostWorkspace[]>;
  addWorkspace(input: { name?: string; cwd: string }): Promise<HostWorkspace>;
  /** Makes an empty project folder in the machine's first workspace root. */
  createWorkspace?(input: { name: string }): Promise<HostWorkspace>;
  /** Clones a git repository there. */
  cloneWorkspace?(input: { url: string; name?: string }): Promise<HostWorkspace>;
  removeWorkspace(id: string): Promise<boolean>;

  listChats(workspaceId?: string): Promise<HostChatSummary[]>;
  createChat(input: HostCreateChatInput): Promise<HostChatSummary>;
  renameChat(chatId: string, title: string): Promise<HostChatSummary | null>;
  deleteChat(chatId: string): Promise<boolean>;
  getChatSnapshot(chatId: string): Promise<HostChatSnapshot | null>;

  prompt(chatId: string, input: PromptInput): Promise<{ turnId: string; steered: boolean }>;
  steer(chatId: string, text: string): Promise<{ steered: boolean }>;
  interrupt(chatId: string): Promise<{ stopped: boolean }>;

  listApprovals(chatId?: string): Promise<HostApprovalRequest[]>;
  resolveApproval(
    approvalId: string,
    decision: HostApprovalDecision,
    opts?: { resolvedBy?: string; isRemote?: boolean },
  ): Promise<HostApprovalResolveResult>;

  listModels(): Promise<HostModelInfo[]>;
  setModel(
    chatId: string,
    provider: string,
    id: string,
    harness?: HarnessId,
  ): Promise<{ ok: boolean }>;
  setThinkingLevel(chatId: string, level: string): Promise<{ ok: boolean }>;
  getDefaultPermissionMode(): Promise<PermissionMode>;
  setDefaultPermissionMode(mode: PermissionMode): Promise<{ permissionMode: PermissionMode }>;
  setChatPermissionMode(
    chatId: string,
    mode: PermissionMode,
  ): Promise<{ permissionMode: PermissionMode }>;
  /** Whether what is said and done in the chat may leave this machine, from now on. */
  setChatContentSync?(chatId: string, enabled: boolean): Promise<HostChatSummary>;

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
    limit?: number,
  ): Promise<Array<{ sha: string; subject: string; author: string; date: string }>>;

  /** Monotonic event log backing GET /events/stream?after=<seq>. */
  readonly events: HostEventLogLike;
}

export interface HostEventLogLike {
  bounds(): { min: number; max: number } | undefined;
  replayPage(
    after: number,
    limit: number,
    maxSeq: number,
  ): { events: HostEvent[]; cursor: number; done: boolean };
  subscribe(listener: (event: HostEvent) => void): () => void;
}

export type HostTransportStatus =
  | 'off'
  | 'connecting'
  | 'online'
  | 'unreachable'
  | 'replaced'
  | 'revoked';

/** Pluggable transport interface (Constructive /v2/ tunnel today; LAN/E2EE/P2P pluggable later). */
export interface HostTransport {
  readonly status: HostTransportStatus;
  start(): void;
  stop(): Promise<void>;
  wake(): void;
  updateFacts(facts: HostFacts): void;
  onStatus(listener: (status: HostTransportStatus, detail?: string) => void): () => void;
}
