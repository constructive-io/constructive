// RemoteHostBridge: drives any Constructive v2 machine host across the /v2/
// reverse tunnel (or directly against a loopback daemon when `local: true`):
//  - Works identically in browsers, Electron, and Node (zero Node imports)
//  - Browser-safe WebSocket subprotocol (`['constructive.tunnel.v2', token]`)
//  - Monotonic `lastSeq` cursor + automatic `?after=<seq>` lossless reconnect
//  - `: gap` event triggers clean full snapshot reload
//  - Negotiated capability validation + `setHidden()` / `wake()` reconciler
//  - Optional `offlineReader` fallback when host is asleep

import {
  hasTunnelCapability,
  isSafeTunnelRoutePath,
  missingTunnelCapabilities,
  parseTunnelMachineStatus,
  tunnelRpcPath,
  tunnelStatusPath,
  tunnelStreamPath
} from '@constructive-db/machine-protocol';

import type {
  BridgeConnectionState,
  FsDirEntry,
  FsReadResult,
  GitStatusResult,
  HostApprovalDecision,
  HostApprovalDecisionResult,
  HostApprovalRequest,
  HostBridge,
  HostChatSnapshot,
  HostChatSummary,
  HostCreateChatInput,
  HostEvent,
  HostFacts,
  HostMachineStatus,
  HostModelInfo,
  HostOverview,
  HostPromptInput,
  HostWorkspace,
  PermissionMode
} from './host-types';
import type { SseEvent } from './sse-parser';
import {
  type StreamSocketLike,
  TunnelStreamClient,
  type WebSocketFactory
} from './stream-client';
import {
  attachTerminal,
  openTerminal,
  type OpenTerminalOptions,
  type Terminal,
  type TerminalHandlers,
  type TerminalLink,
  type TerminalList,
  type TerminalSize
} from './terminal';

export type { StreamSocketLike, WebSocketFactory };

/** Optional read-only history provider (e.g. synced mirror) used when host is asleep. */
export interface OfflineHistoryReader {
  getOverview?(): Promise<HostOverview | null>;
  listChats?(workspaceId?: string): Promise<HostChatSummary[]>;
  getChatSnapshot?(chatId: string): Promise<HostChatSnapshot | null>;
}

export interface RemoteHostBridgeOptions {
  /** Base HTTP(S) or WS(S) URL of the Constructive machine-relay (or loopback daemon when `local: true`). */
  relayUrl: string;
  databaseId: string;
  machineId: string;
  label: string;
  /** Returns bearer credential (`apiKey ?? accessToken`). */
  getBearer: () => Promise<string | null> | string | null;
  /** Optional hook invoked when relay rejects auth with HTTP 401 or WS 4001. */
  onAuthRefused?: (message: string) => void;
  /** Optional read-only fallback when the host is asleep / offline. */
  offlineReader?: OfflineHistoryReader;
  /** True only for a direct loopback bridge. */
  local?: boolean;
  /** Optional fanout topic filter for the event stream. */
  topic?: string;
  /** Capabilities the host must advertise before streaming attaches. */
  requiredCapabilities?: readonly string[];
  /** Optional hook invoked when the host lacks one or more `requiredCapabilities`. */
  onUnsupportedCapability?: (missing: string[], message: string) => void;
  /** Override fetch implementation (defaults to globalThis.fetch). */
  fetchFn?: typeof fetch;
  /** Override WebSocket constructor (defaults to globalThis.WebSocket). */
  createWebSocket?: WebSocketFactory;
  reconnectInitialMs?: number;
  reconnectMaxMs?: number;
}

export class RemoteBridgeError extends Error {
  readonly status: number;
  /** The host's own name for the refusal. An answer of the relay has none. */
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'RemoteBridgeError';
    this.status = status;
    this.code = code;
  }
}

export class UnsupportedCapabilityError extends Error {
  readonly missing: string[];
  constructor(missing: string[], message?: string) {
    super(message ?? `Host is missing required capabilities: ${missing.join(', ')}`);
    this.name = 'UnsupportedCapabilityError';
    this.missing = [...missing];
  }
}

/** The other end may be gone without a word. */
const ANSWER_MS = 15_000;

const isAuthError = (err: unknown): boolean =>
  err instanceof RemoteBridgeError && (err.status === 401 || err.status === 403);

function toOrigin(urlStr: string, kind: 'http' | 'ws'): string {
  const u = new URL(urlStr);
  if (kind === 'http') {
    if (u.protocol === 'wss:') u.protocol = 'https:';
    if (u.protocol === 'ws:') u.protocol = 'http:';
  } else {
    if (u.protocol === 'https:') u.protocol = 'wss:';
    if (u.protocol === 'http:') u.protocol = 'ws:';
  }
  return u.origin;
}

export class RemoteHostBridge implements HostBridge {
  readonly machineId: string;
  readonly label: string;
  readonly capabilities: { local: boolean };

  private readonly opts: RemoteHostBridgeOptions;
  private readonly httpOrigin: string;
  private readonly wsOrigin: string;
  private readonly fetchFn: typeof fetch;
  private readonly stream: TunnelStreamClient;
  private latestFacts: HostFacts | null = null;

  constructor(options: RemoteHostBridgeOptions) {
    this.opts = options;
    this.machineId = options.machineId;
    this.label = options.label;
    this.capabilities = { local: options.local === true };
    this.httpOrigin = toOrigin(options.relayUrl, 'http');
    this.wsOrigin = toOrigin(options.relayUrl, 'ws');
    this.fetchFn = options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));

    this.stream = this.createStream<HostEvent>(
      options.topic,
      options.requiredCapabilities,
      options.onUnsupportedCapability
    );
  }

  private createStream<E extends SseEvent>(
    topic: string | undefined,
    requiredCapabilities: readonly string[] | undefined,
    onUnsupportedCapability?: RemoteHostBridgeOptions['onUnsupportedCapability']
  ): TunnelStreamClient<E> {
    const options = this.opts;
    return new TunnelStreamClient<E>({
      label: options.label,
      local: this.capabilities.local,
      hasOfflineReader: Boolean(options.offlineReader),
      streamWsUrl: lastSeq => {
        const path = tunnelStreamPath(this.opts.databaseId, this.machineId, {
          after: lastSeq > 0 ? lastSeq : undefined,
          topic
        });
        return `${this.wsOrigin}${path}`;
      },
      getBearer: () => this.bearerOrThrow(),
      getStatus: () => this.getStatus(),
      isAuthError,
      onAuthRefused: options.onAuthRefused,
      requiredCapabilities,
      onCapabilitiesNegotiated: caps => {
        if (caps.length === 0) {
          this.latestFacts = null;
        }
      },
      onUnsupportedCapability,
      createWs:
        options.createWebSocket ??
        ((url, protocols) => new globalThis.WebSocket(url, protocols) as unknown as StreamSocketLike),
      reconnectInitialMs: options.reconnectInitialMs ?? 250,
      reconnectMaxMs: options.reconnectMaxMs ?? 10_000
    });
  }

  get connectionState(): BridgeConnectionState {
    return this.stream.state;
  }

  get lastSeq(): number {
    return this.stream.lastSeq;
  }

  get negotiatedCapabilities(): readonly string[] {
    if (this.latestFacts?.capabilities) return this.latestFacts.capabilities;
    return this.stream.capabilities;
  }

  hasCapability(capability: string): boolean {
    if (this.latestFacts) {
      return hasTunnelCapability(this.latestFacts, capability);
    }
    return this.stream.capabilities.includes(capability);
  }

  assertCapabilities(required: readonly string[]): void {
    const missing = this.latestFacts
      ? missingTunnelCapabilities(this.latestFacts, required)
      : required.filter(cap => !this.stream.capabilities.includes(cap));
    if (missing.length > 0) {
      throw new UnsupportedCapabilityError(
        missing,
        `${this.label} is missing required capabilities: ${missing.join(', ')}`
      );
    }
  }

  onEvent(listener: (event: HostEvent) => void): () => void {
    return this.stream.onEvent(listener);
  }

  onGap(listener: () => void): () => void {
    return this.stream.onGap(listener);
  }

  onConnectionChange(listener: (state: BridgeConnectionState) => void): () => void {
    return this.stream.onConnectionChange(listener);
  }

  connect(): void {
    this.stream.connect();
  }

  setHidden(hidden: boolean): void {
    this.stream.setHidden(hidden);
  }

  wake(): void {
    this.stream.wake();
  }

  dispose(): void {
    this.stream.dispose();
  }

  close(): void {
    this.dispose();
  }

  listTerminals(): Promise<TerminalList> {
    return this.rpc('GET', '/term');
  }

  openTerminal(options: OpenTerminalOptions, handlers: TerminalHandlers): Promise<Terminal> {
    return openTerminal(this.terminalLink, options, handlers);
  }

  attachTerminal(id: string, size: TerminalSize, handlers: TerminalHandlers): Promise<Terminal> {
    return attachTerminal(this.terminalLink, id, size, handlers);
  }

  private readonly terminalLink: TerminalLink = {
    call: (method, path, body) => this.rpc(method, path, body, AbortSignal.timeout(ANSWER_MS)),
    stream: topic => this.createStream(topic, ['term']),
    isRefusal: err => err instanceof RemoteBridgeError && err.code !== undefined,
    isAuthError
  };

  private rpcUrl(routePath: string): string {
    const clean = routePath.startsWith('/') ? routePath : `/${routePath}`;
    if (!isSafeTunnelRoutePath(clean)) {
      throw new RemoteBridgeError(400, `Unsafe tunnel route path: ${routePath}`);
    }
    if (this.capabilities.local) return `${this.httpOrigin}${clean}`;
    return `${this.httpOrigin}${tunnelRpcPath(this.opts.databaseId, this.machineId, clean)}`;
  }

  private statusUrl(): string {
    if (this.capabilities.local) return `${this.httpOrigin}/health`;
    return `${this.httpOrigin}${tunnelStatusPath(this.opts.databaseId, this.machineId)}`;
  }

  private failAuth(message: string, status = 401): never {
    this.stream.setState({ status: 'auth_error', message });
    this.opts.onAuthRefused?.(message);
    throw new RemoteBridgeError(status, message);
  }

  private async bearerOrThrow(): Promise<string> {
    const token = await this.opts.getBearer();
    if (!token) this.failAuth('Not signed in — sign in to reach this machine.');
    return token;
  }

  private async request(
    url: () => string,
    method: string,
    body?: unknown,
    signal?: AbortSignal
  ): Promise<Response> {
    const bearer = await this.bearerOrThrow();
    const res = await this.fetchFn(url(), {
      method,
      headers: {
        authorization: `Bearer ${bearer}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal
    });

    if (res.status === 401) this.failAuth('Your Constructive session expired — sign in again.', 401);
    return res;
  }

  private failForbidden(): never {
    return this.failAuth('You do not have permission to access this machine.', 403);
  }

  private async rpc<T>(
    method: string,
    routePath: string,
    body?: unknown,
    signal?: AbortSignal
  ): Promise<T> {
    const res = await this.request(() => this.rpcUrl(routePath), method, body, signal);
    const text = await res.text();
    let parsed: unknown;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (res.ok) throw new RemoteBridgeError(res.status, 'Host returned invalid JSON');
        parsed = { error: text };
      }
    }

    if (!res.ok) {
      const message =
        typeof (parsed as { error?: unknown })?.error === 'string'
          ? (parsed as { error: string }).error
          : `Host request failed (HTTP ${res.status})`;
      const code = (parsed as { code?: unknown })?.code;
      // The machine keeps this caller; it only refused the path.
      if (res.status === 403 && code !== 'path_refused') this.failForbidden();
      throw new RemoteBridgeError(res.status, message, typeof code === 'string' ? code : undefined);
    }
    if (!text) throw new RemoteBridgeError(res.status, 'Host returned an empty response');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new RemoteBridgeError(res.status, 'Host response must be a JSON object');
    }
    return parsed as T;
  }

  async getStatus(): Promise<HostMachineStatus> {
    const signal = AbortSignal.timeout(ANSWER_MS);
    const res = await this.request(() => this.statusUrl(), 'GET', undefined, signal);
    if (res.status === 403) this.failForbidden();
    if (!res.ok) {
      throw new RemoteBridgeError(res.status, `Machine status failed (HTTP ${res.status})`);
    }
    if (this.capabilities.local) {
      let facts: HostFacts | null = null;
      try {
        const body = (await res.json()) as { facts?: HostFacts | null } | null;
        if (body && typeof body === 'object' && body.facts && typeof body.facts === 'object') {
          facts = body.facts;
        }
      } catch {
        // Local /health endpoints may return plain text without JSON facts
      }
      if (facts) {
        this.latestFacts = facts;
      }
      return {
        online: true,
        machineId: this.machineId,
        facts,
        connectedAt: null,
        activeStreams: 0,
        viewerCount: 1
      };
    }
    const status = parseTunnelMachineStatus(await res.json());
    if (status.facts) {
      this.latestFacts = status.facts;
    }
    return status;
  }

  async getOverview(): Promise<HostOverview> {
    try {
      const overview = await this.rpc<HostOverview>('GET', '/overview');
      if (overview.facts) {
        this.latestFacts = overview.facts;
      }
      this.stream.advanceSeq(overview.lastSeq);
      return overview;
    } catch (err) {
      if (
        err instanceof RemoteBridgeError &&
        (err.status === 404 || err.status === 502) &&
        this.opts.offlineReader?.getOverview
      ) {
        const cached = await this.opts.offlineReader.getOverview();
        if (cached) {
          this.stream.setState({
            status: 'offline',
            reason: `${this.label} is offline — showing read-only synced history`,
            readOnlyHistoryAvailable: true
          });
          return cached;
        }
      }
      throw err;
    }
  }

  async listWorkspaces(): Promise<HostWorkspace[]> {
    const res = await this.rpc<{ workspaces: HostWorkspace[] }>('GET', '/workspaces');
    return res.workspaces;
  }

  async addWorkspace(input: { name?: string; cwd: string }): Promise<HostWorkspace> {
    const res = await this.rpc<{ workspace: HostWorkspace }>('POST', '/workspaces', input);
    return res.workspace;
  }

  async createWorkspace(input: { name: string }): Promise<HostWorkspace> {
    const res = await this.rpc<{ workspace: HostWorkspace }>('POST', '/workspaces/create', input);
    return res.workspace;
  }

  async cloneWorkspace(input: { url: string; name?: string }): Promise<HostWorkspace> {
    const res = await this.rpc<{ workspace: HostWorkspace } | { error: string }>(
      'POST',
      '/workspaces/clone',
      input
    );
    // A long clone has its answer under way before it can fail.
    if ('error' in res) throw new RemoteBridgeError(500, res.error);
    return res.workspace;
  }

  async removeWorkspace(id: string): Promise<boolean> {
    const res = await this.rpc<{ removed: boolean }>(
      'DELETE',
      `/workspaces/${encodeURIComponent(id)}`
    );
    return res.removed;
  }

  async listChats(workspaceId?: string): Promise<HostChatSummary[]> {
    try {
      const qs = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
      const res = await this.rpc<{ chats: HostChatSummary[] }>('GET', `/chats${qs}`);
      return res.chats;
    } catch (err) {
      if (
        err instanceof RemoteBridgeError &&
        (err.status === 404 || err.status === 502) &&
        this.opts.offlineReader?.listChats
      ) {
        return this.opts.offlineReader.listChats(workspaceId);
      }
      throw err;
    }
  }

  async createChat(input: HostCreateChatInput): Promise<HostChatSummary> {
    const res = await this.rpc<{ chat: HostChatSummary }>('POST', '/chats', input);
    return res.chat;
  }

  async renameChat(chatId: string, title: string): Promise<HostChatSummary | null> {
    const res = await this.rpc<{ chat: HostChatSummary }>(
      'POST',
      `/chats/${encodeURIComponent(chatId)}/rename`,
      { title }
    );
    return res.chat;
  }

  async deleteChat(chatId: string): Promise<boolean> {
    const res = await this.rpc<{ deleted: boolean }>(
      'DELETE',
      `/chats/${encodeURIComponent(chatId)}`
    );
    return res.deleted;
  }

  async getChatSnapshot(chatId: string): Promise<HostChatSnapshot | null> {
    try {
      const snapshot = await this.rpc<HostChatSnapshot>(
        'GET',
        `/chats/${encodeURIComponent(chatId)}/snapshot`
      );
      this.stream.advanceSeq(snapshot.lastSeq);
      return snapshot;
    } catch (err) {
      if (err instanceof RemoteBridgeError && (err.status === 404 || err.status === 502)) {
        const hostOffline =
          err.status === 502 ||
          /offline|not connected|unreachable/i.test(err.message) ||
          (this.stream.isStarted && this.stream.state.status === 'offline');
        if (!hostOffline && /^chat not found[.!]?$/i.test(err.message.trim())) return null;
        if (this.opts.offlineReader?.getChatSnapshot) {
          const fallback = await this.opts.offlineReader.getChatSnapshot(chatId);
          if (fallback) return fallback;
        }
        if (!hostOffline) return null;
      }
      throw err;
    }
  }

  async prompt(
    chatId: string,
    input: HostPromptInput
  ): Promise<{ turnId: string; steered: boolean }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/prompt`, input);
  }

  async steer(chatId: string, text: string): Promise<{ steered: boolean }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/steer`, { text });
  }

  async interrupt(chatId: string): Promise<{ stopped: boolean }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/interrupt`, {});
  }

  async listApprovals(chatId?: string): Promise<HostApprovalRequest[]> {
    const qs = chatId ? `?chatId=${encodeURIComponent(chatId)}` : '';
    const res = await this.rpc<{ approvals: HostApprovalRequest[] }>('GET', `/approvals${qs}`);
    return res.approvals;
  }

  async resolveApproval(
    approvalId: string,
    decision: HostApprovalDecision
  ): Promise<HostApprovalDecisionResult> {
    const bearer = await this.bearerOrThrow();
    const res = await this.fetchFn(
      this.rpcUrl(`/approvals/${encodeURIComponent(approvalId)}`),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${bearer}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ decision })
      }
    );
    if (res.status === 401) {
      const msg = 'Your Constructive session expired — sign in again.';
      this.stream.setState({ status: 'auth_error', message: msg });
      this.opts.onAuthRefused?.(msg);
      throw new RemoteBridgeError(401, msg);
    }
    const data = (await res.json().catch(() => ({}))) as Partial<HostApprovalDecisionResult> & {
      error?: string;
    };
    // An answer without `resolved` is not the host's, and its `code` is from another list.
    if (typeof data.resolved !== 'boolean') return { resolved: false, reason: data.error };
    return data as HostApprovalDecisionResult;
  }

  async listModels(): Promise<HostModelInfo[]> {
    const res = await this.rpc<{ models: HostModelInfo[] }>('GET', '/models');
    return res.models;
  }

  async setModel(chatId: string, provider: string, id: string): Promise<{ ok: boolean }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/model`, { provider, id });
  }

  async setThinkingLevel(chatId: string, level: string): Promise<{ ok: boolean }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/thinking`, { level });
  }

  async getDefaultPermissionMode(): Promise<PermissionMode> {
    return (await this.rpc<{ permissionMode: PermissionMode }>('GET', '/permissions/default'))
      .permissionMode;
  }

  async setDefaultPermissionMode(
    mode: PermissionMode
  ): Promise<{ permissionMode: PermissionMode }> {
    return this.rpc('POST', '/permissions/default', { permissionMode: mode });
  }

  async setChatPermissionMode(
    chatId: string,
    mode: PermissionMode
  ): Promise<{ permissionMode: PermissionMode }> {
    return this.rpc('POST', `/chats/${encodeURIComponent(chatId)}/permission-mode`, {
      permissionMode: mode
    });
  }

  async setChatContentSync(chatId: string, enabled: boolean): Promise<HostChatSummary> {
    const res = await this.rpc<{ chat: HostChatSummary }>(
      'POST',
      `/chats/${encodeURIComponent(chatId)}/content-sync`,
      { enabled }
    );
    return res.chat;
  }

  async fsList(workspaceId: string, relPath = ''): Promise<FsDirEntry[]> {
    const res = await this.rpc<{ entries: FsDirEntry[] }>('POST', '/fs/list', {
      workspaceId,
      relPath
    });
    return res.entries;
  }

  async fsRead(workspaceId: string, relPath: string, maxBytes?: number): Promise<FsReadResult> {
    return this.rpc('POST', '/fs/read', { workspaceId, relPath, maxBytes });
  }

  async fsWrite(workspaceId: string, relPath: string, content: string): Promise<{ ok: boolean }> {
    return this.rpc('POST', '/fs/write', { workspaceId, relPath, content });
  }

  async fsSearch(workspaceId: string, query: string, limit?: number): Promise<string[]> {
    const res = await this.rpc<{ matches: string[] }>('POST', '/fs/search', {
      workspaceId,
      query,
      limit
    });
    return res.matches;
  }

  async gitStatus(workspaceId: string): Promise<GitStatusResult> {
    return this.rpc('POST', '/git/status', { workspaceId });
  }

  async gitDiff(workspaceId: string, relPath?: string, staged = false): Promise<{ diff: string }> {
    return this.rpc('POST', '/git/diff', { workspaceId, relPath, staged });
  }

  async gitStage(workspaceId: string, paths: string[]): Promise<{ ok: boolean }> {
    return this.rpc('POST', '/git/stage', { workspaceId, paths });
  }

  async gitUnstage(workspaceId: string, paths: string[]): Promise<{ ok: boolean }> {
    return this.rpc('POST', '/git/unstage', { workspaceId, paths });
  }

  async gitCommit(workspaceId: string, message: string): Promise<{ sha: string }> {
    return this.rpc('POST', '/git/commit', { workspaceId, message });
  }

  async gitLog(
    workspaceId: string,
    limit = 20
  ): Promise<Array<{ sha: string; subject: string; author: string; date: string }>> {
    const res = await this.rpc<{
      commits: Array<{ sha: string; subject: string; author: string; date: string }>;
    }>('POST', '/git/log', { workspaceId, limit });
    return res.commits;
  }
}
