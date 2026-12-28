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
import { SseStreamParser } from './sse-parser';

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
  /** Reconnect after this many milliseconds without a stream frame. Disabled by default. */
  deadStreamTimeoutMs?: number;
  /** Override how often an open stream is checked for inactivity. */
  watchdogIntervalMs?: number;
}

export class TunnelStreamClient {
  private readonly opts: TunnelStreamClientOptions;
  private readonly eventListeners = new Set<(event: HostEvent) => void>();
  private readonly gapListeners = new Set<() => void>();
  private readonly connListeners = new Set<(state: BridgeConnectionState) => void>();
  private readonly parser: SseStreamParser;

  private _state: BridgeConnectionState = { status: 'offline' };
  private _lastSeq = 0;
  private socket: StreamSocketLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private checkStreamLiveness?: () => boolean;
  private attempt = 0;
  private hidden = false;
  private disposed = false;
  private started = false;
  private opening = false;
  private lastWakeProbeAt = 0;
  private negotiatedCapabilities: string[] = [];

  constructor(options: TunnelStreamClientOptions) {
    this.opts = options;
    this.parser = new SseStreamParser({
      onEvent: (event, id) => {
        this.advanceSeq(id ?? event.seq);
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

  onEvent(listener: (event: HostEvent) => void): () => void {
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
    if (this.opening || this.socket) return;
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
      if (this.checkStreamLiveness?.()) return;
      const now = Date.now();
      if (now - this.lastWakeProbeAt < 2000) return;
      this.lastWakeProbeAt = now;
      void this.opts
        .getStatus()
        .then(st => {
          if (this.socket !== probedSocket || probedSocket.readyState !== 1) return;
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
          if (this.socket !== probedSocket || probedSocket.readyState !== 1) return;
          if (this.opts.isAuthError(err)) {
            this.stopWatchdog();
            this.socket = null;
            probedSocket.close(1000, 'auth refused');
            return;
          }
          probedSocket.close(TUNNEL_CLOSE_OFFLINE, 'wake probe failed');
        });
      return;
    }
    // A closing socket still owns the cursor until its queued frames have drained.
    if (this.opening || this.socket) return;
    this.attempt = 0;
    void this.openStream();
  }

  dispose(): void {
    this.disposed = true;
    this.started = false;
    this.stopWatchdog();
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

  private stopWatchdog(): void {
    if (this.watchdogTimer !== null) clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
    this.checkStreamLiveness = undefined;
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
    if (this.opening || this.socket || this.disposed || !this.started || this.hidden) return;
    this.opening = true;
    try {
      this.setState({ status: 'connecting', attempt: this.attempt });

      let bearer: string;
      try {
        bearer = await this.opts.getBearer();
      } catch {
        return;
      }

      let initialViewerCount: number | undefined;
      const needsCapabilityCheck =
        Boolean(this.opts.requiredCapabilities && this.opts.requiredCapabilities.length > 0);
      if (!this.opts.local || needsCapabilityCheck) {
        try {
          const status = await this.opts.getStatus();
          if (!status.online) {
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
          if (this.opts.isAuthError(err)) return;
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

      const ws = this.opts.createWs(
        this.opts.streamWsUrl(this._lastSeq),
        tunnelSubprotocols(bearer)
      );
      this.socket = ws;
      const decoder = new TextDecoder();
      let queued: Promise<void> | undefined;
      let closing = false;
      let lastFrameAt = 0;
      const feed = (text: string) => {
        if (text && this.socket === ws) this.parser.feed(text);
      };
      const enqueue = (work: () => void | Promise<void>) => {
        const next = (queued ?? Promise.resolve()).then(work).catch(() => {
          // A failed Blob read must not block later frames or close delivery.
        });
        queued = next;
        void next.then(() => {
          if (queued === next) queued = undefined;
        });
      };
      const close = (ev: { code?: number; reason?: string }) => {
        if (closing || this.socket !== ws) return;
        closing = true;
        this.stopWatchdog();
        const deliver = () => {
          if (this.socket !== ws) return;
          feed(decoder.decode());
          if (this.socket !== ws) return;
          this.socket = null;
          if (this.disposed || !this.started) return;
          if (ev.code === TUNNEL_CLOSE_UNAUTHORIZED || ev.code === TUNNEL_CLOSE_FORBIDDEN) {
            const msg = ev.reason || 'Machine access refused';
            this.setState({ status: 'auth_error', message: msg });
            if (ev.code === TUNNEL_CLOSE_UNAUTHORIZED) this.opts.onAuthRefused?.(msg);
            return;
          }
          this.setState({
            status: 'offline',
            reason: ev.reason || `${this.opts.label} disconnected`,
            readOnlyHistoryAvailable: this.opts.hasOfflineReader
          });
          this.scheduleReconnect();
        };
        if (queued) enqueue(deliver);
        else deliver();
      };

      ws.addEventListener('open', () => {
        if (this.socket !== ws || closing) return;
        lastFrameAt = Date.now();
        const timeout = this.opts.deadStreamTimeoutMs;
        if (timeout !== undefined && Number.isFinite(timeout) && timeout > 0) {
          const interval = this.opts.watchdogIntervalMs;
          const check = () => {
            if (
              this.socket !== ws ||
              ws.readyState !== 1 ||
              Date.now() - lastFrameAt < timeout
            ) return false;
            ws.close(TUNNEL_CLOSE_OFFLINE, 'stale stream');
            close({ code: TUNNEL_CLOSE_OFFLINE, reason: 'stale stream' });
            return true;
          };
          this.checkStreamLiveness = check;
          this.watchdogTimer = setInterval(
            check,
            interval !== undefined && Number.isFinite(interval) && interval > 0
              ? interval
              : Math.min(timeout, 1000)
          );
        }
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
        if (this.socket !== ws || closing) return;
        lastFrameAt = Date.now();
        const { data } = ev;
        if (typeof Blob !== 'undefined' && data instanceof Blob) {
          enqueue(async () => {
            if (this.socket !== ws) return;
            const bytes = await data.arrayBuffer();
            if (this.socket === ws) feed(decoder.decode(bytes, { stream: true }));
          });
          return;
        }
        const decode = () => {
          if (this.socket !== ws) return;
          if (typeof data === 'string') {
            feed(decoder.decode() + data);
          } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
            feed(decoder.decode(data, { stream: true }));
          }
        };
        if (queued) enqueue(decode);
        else decode();
      });

      ws.addEventListener('error', () => {
        // Handled in close listener
      });

      ws.addEventListener('close', close);
    } finally {
      this.opening = false;
    }
  }
}
