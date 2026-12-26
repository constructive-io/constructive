// WebSocket SSE-over-tunnel stream client with monotonic `lastSeq` cursor,
// exponential backoff, capability validation, visibility-aware pausing, and
// instant `wake()` probing.
// Browser-safe AND Node-safe (via injectable `createWs`).

import {
  missingTunnelCapabilities,
  TUNNEL_CLOSE_FORBIDDEN,
  TUNNEL_CLOSE_OFFLINE,
  TUNNEL_CLOSE_UNAUTHORIZED,
  tunnelSubprotocols
} from '@constructive-db/machine-protocol';

import type { BridgeConnectionState, HostEvent, HostMachineStatus } from './host-types';
import { type SseEvent, SseStreamParser } from './sse-parser';

export interface StreamSocketLike {
  readonly readyState: number;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
  addEventListener(type: 'error', listener: (ev: unknown) => void): void;
  addEventListener(
    type: 'close',
    listener: (ev: { code?: number; reason?: string }) => void
  ): void;
}

/** A host says something every 20 seconds. The link is dead after this, whatever the socket says. */
const SILENCE_MS = 45_000;

export type WebSocketFactory = (url: string, protocols: string[]) => StreamSocketLike;

export interface TunnelStreamClientOptions {
  label: string;
  local: boolean;
  hasOfflineReader: boolean;
  streamWsUrl: (lastSeq: number) => string;
  getBearer: () => Promise<string>;
  getStatus: () => Promise<HostMachineStatus>;
  isAuthError: (err: unknown) => boolean;
  onAuthRefused?: (message: string) => void;
  requiredCapabilities?: readonly string[];
  onUnsupportedCapability?: (missing: string[], message: string) => void;
  onCapabilitiesNegotiated?: (capabilities: string[]) => void;
  createWs: WebSocketFactory;
  reconnectInitialMs: number;
  reconnectMaxMs: number;
}

export class TunnelStreamClient<E extends SseEvent = HostEvent> {
  private readonly opts: TunnelStreamClientOptions;
  private readonly eventListeners = new Set<(event: E) => void>();
  private readonly gapListeners = new Set<() => void>();
  private readonly connListeners = new Set<(state: BridgeConnectionState) => void>();
  private readonly parser: SseStreamParser<E>;

  private _state: BridgeConnectionState = { status: 'offline' };
  private _lastSeq = 0;
  private socket: StreamSocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private hidden = false;
  private disposed = false;
  private started = false;
  private opening = false;
  private lastWakeProbeAt = 0;
  private negotiatedCapabilities: string[] = [];

  constructor(options: TunnelStreamClientOptions) {
    this.opts = options;
    this.parser = new SseStreamParser<E>({
      onEvent: (event, id) => {
        this.advanceSeq(id ?? event.seq ?? 0);
        for (const listener of [...this.eventListeners]) {
          try {
            listener(event);
          } catch {
            // Isolate subscriber errors
          }
        }
      },
      onGap: () => {
        for (const listener of [...this.gapListeners]) {
          try {
            listener();
          } catch {
            // Isolate subscriber errors
          }
        }
      }
    });
  }

  get state(): BridgeConnectionState {
    return this._state;
  }

  get isStarted(): boolean {
    return this.started;
  }

  get lastSeq(): number {
    return this._lastSeq;
  }

  get capabilities(): readonly string[] {
    return this.negotiatedCapabilities;
  }

  advanceSeq(seq: number): void {
    if (seq > 0 && seq > this._lastSeq) {
      this._lastSeq = seq;
    }
  }

  setState(next: BridgeConnectionState): void {
    this._state = next;
    for (const listener of [...this.connListeners]) {
      try {
        listener(next);
      } catch {
        // Ignore broken listener
      }
    }
  }

  onEvent(listener: (event: E) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onGap(listener: () => void): () => void {
    this.gapListeners.add(listener);
    return () => {
      this.gapListeners.delete(listener);
    };
  }

  onConnectionChange(listener: (state: BridgeConnectionState) => void): () => void {
    this.connListeners.add(listener);
    return () => {
      this.connListeners.delete(listener);
    };
  }

  connect(): void {
    if (this.disposed) return;
    this.started = true;
    if (this.hidden) return;
    if (
      this.opening ||
      (this.socket && (this.socket.readyState === 0 || this.socket.readyState === 1))
    ) {
      return;
    }
    void this.openStream();
  }

  setHidden(hidden: boolean): void {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    if (hidden) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    } else if (this.started && !this.disposed) {
      this.wake();
    }
  }

  wake(): void {
    if (this.disposed || !this.started || this.hidden) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const probedSocket = this.socket;
    if (probedSocket && probedSocket.readyState === 1) {
      const now = Date.now();
      if (now - this.lastWakeProbeAt < 2000) return;
      this.lastWakeProbeAt = now;
      void this.opts
        .getStatus()
        .then(st => {
          if (this.socket !== probedSocket) return;
          if (!st.online) {
            probedSocket.close(TUNNEL_CLOSE_OFFLINE, 'host offline on wake probe');
          } else {
            if (st.facts) this.recordCapabilities(st);
            this.setState({
              status: 'connected',
              viewerCount: st.viewerCount,
              ...(this.negotiatedCapabilities.length > 0
                ? { capabilities: [...this.negotiatedCapabilities] }
                : {})
            });
          }
        })
        .catch(err => {
          if (this.socket !== probedSocket) return;
          if (this.opts.isAuthError(err)) {
            this.socket = null;
            probedSocket.close(1000, 'auth refused');
            return;
          }
          probedSocket.close(TUNNEL_CLOSE_OFFLINE, 'wake probe failed');
        });
      return;
    }
    if (this.opening || (this.socket && this.socket.readyState === 0)) return;
    this.attempt = 0;
    void this.openStream();
  }

  /** Gives up the connection and dials a new one. */
  redial(reason: string): void {
    const ws = this.socket;
    if (!ws) return;
    this.lost(reason);
    ws.close(1000, 'replaced');
  }

  dispose(): void {
    this.disposed = true;
    this.started = false;
    clearTimeout(this.silenceTimer);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.socket;
    this.socket = null;
    ws?.close(1000, 'bridge disposed');
    this.eventListeners.clear();
    this.gapListeners.clear();
    this.connListeners.clear();
  }

  private recordCapabilities(status: HostMachineStatus): void {
    const caps = status.facts?.capabilities ?? [];
    this.negotiatedCapabilities = [...caps];
    this.opts.onCapabilitiesNegotiated?.(this.negotiatedCapabilities);
  }

  private stopIfRefused(err: unknown): boolean {
    if (!this.opts.isAuthError(err)) return false;
    if (this._state.status !== 'auth_error') {
      this.setState({ status: 'auth_error', message: (err as Error).message });
    }
    return true;
  }

  private expectSound(): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => this.redial(`${this.opts.label} went silent`), SILENCE_MS);
  }

  private lost(reason: string): void {
    this.socket = null;
    clearTimeout(this.silenceTimer);
    if (this.disposed || !this.started) return;
    this.setState({
      status: 'offline',
      reason,
      readOnlyHistoryAvailable: this.opts.hasOfflineReader
    });
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.started || this.hidden || this.reconnectTimer) return;
    const wait = Math.min(this.opts.reconnectMaxMs, this.opts.reconnectInitialMs * 2 ** this.attempt);
    this.attempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openStream();
    }, wait);
  }

  private async openStream(): Promise<void> {
    if (this.opening || this.disposed || !this.started || this.hidden) return;
    this.opening = true;
    try {
      this.setState({ status: 'connecting', attempt: this.attempt });

      let bearer: string;
      try {
        bearer = await this.opts.getBearer();
      } catch (err) {
        this.stopIfRefused(err);
        return;
      }

      let initialViewerCount: number | undefined;
      const needsCapabilityCheck =
        Boolean(this.opts.requiredCapabilities && this.opts.requiredCapabilities.length > 0);
      if (!this.opts.local || needsCapabilityCheck) {
        try {
          const status = await this.opts.getStatus();
          // Right after it connects, a machine has not said yet what it can do.
          if (!status.online || (needsCapabilityCheck && !this.opts.local && !status.facts)) {
            this.setState({
              status: 'offline',
              reason: `${this.opts.label} is offline`,
              readOnlyHistoryAvailable: this.opts.hasOfflineReader
            });
            this.scheduleReconnect();
            return;
          }
          this.recordCapabilities(status);
          initialViewerCount = status.viewerCount;
          const required = this.opts.requiredCapabilities;
          if (required && required.length > 0) {
            const missing = missingTunnelCapabilities(status.facts, required);
            if (missing.length > 0) {
              const message = `${this.opts.label} is missing required capabilities: ${missing.join(', ')}`;
              this.setState({ status: 'unsupported_capability', missing, message });
              this.opts.onUnsupportedCapability?.(missing, message);
              return;
            }
          }
        } catch (err) {
          if (this.stopIfRefused(err)) return;
          this.setState({
            status: 'offline',
            reason: err instanceof Error ? err.message : 'Unable to reach machine relay',
            readOnlyHistoryAvailable: this.opts.hasOfflineReader
          });
          this.scheduleReconnect();
          return;
        }
      }

      if (this.disposed || !this.started || this.hidden) return;
      this.parser.reset();

      const prev = this.socket;
      if (prev) {
        this.socket = null;
        prev.close(1000, 'replaced');
      }

      const ws = this.opts.createWs(
        this.opts.streamWsUrl(this._lastSeq),
        tunnelSubprotocols(bearer)
      );
      this.socket = ws;
      this.expectSound();

      ws.addEventListener('open', () => {
        if (this.socket !== ws) return;
        this.attempt = 0;
        this.setState({
          status: 'connected',
          ...(initialViewerCount !== undefined ? { viewerCount: initialViewerCount } : {}),
          ...(this.negotiatedCapabilities.length > 0
            ? { capabilities: [...this.negotiatedCapabilities] }
            : {})
        });
      });

      ws.addEventListener('message', ev => {
        if (this.socket !== ws) return;
        this.expectSound();
        const text =
          typeof ev.data === 'string'
            ? ev.data
            : ev.data instanceof ArrayBuffer
              ? new TextDecoder().decode(ev.data)
              : String(ev.data ?? '');
        this.parser.feed(text);
      });

      ws.addEventListener('error', () => {
        // Handled in close listener
      });

      ws.addEventListener('close', ev => {
        if (this.socket !== ws) return;
        if (ev.code === TUNNEL_CLOSE_UNAUTHORIZED || ev.code === TUNNEL_CLOSE_FORBIDDEN) {
          this.socket = null;
          clearTimeout(this.silenceTimer);
          const msg = ev.reason || 'Machine access refused';
          this.setState({ status: 'auth_error', message: msg });
          if (ev.code === TUNNEL_CLOSE_UNAUTHORIZED) this.opts.onAuthRefused?.(msg);
          return;
        }
        this.lost(ev.reason || `${this.opts.label} disconnected`);
      });
    } finally {
      this.opening = false;
    }
  }
}
