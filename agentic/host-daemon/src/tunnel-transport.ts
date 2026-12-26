// Outbound-only Constructive /v2/ Reverse-Tunnel Transport (`HostTransport`).
//
// Dials `wss://<relay>/v2/machines/connect` outbound (100% NAT/cellular-proof,
// zero open ports on the MacBook), exchanges the enrollment token for a
// short-lived `cnc_lane_v1` lane credential held in memory only, publishes
// `host_facts`, and bridges every incoming multiplexed `stream_open` (RPC or
// SSE) directly to the Host Daemon's loopback Control API.
//
// Lifecycle guarantees:
//  - Exponential backoff reconnect (1s -> 60s with jitter), forever
//  - `revoked` (4003, or the enrollment token refused with 401 twice in a row)
//    and `replaced` (4409) hold until the relay accepts the host again; it is
//    asked every few minutes, so a host turned away by mistake comes back by itself
//  - `wake()` cuts backoff immediately on OS resume / network online
//  - Stamps `x-constructive-remote: 1` and `x-constructive-client-id` on every
//    tunneled call so `desktopOnly` approval gates stay strictly enforced.

import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';

import {
  decodeTunnelFrame,
  encodeTunnelFrame,
  HEADER_MACHINE_DATABASE,
  HEADER_MACHINE_ID,
  TUNNEL_CLOSE_FORBIDDEN,
  TUNNEL_CLOSE_REPLACED,
  TUNNEL_HOST_CONNECT_PATH,
  type TunnelFrame,
} from '@constructive-db/machine-protocol';
import { WebSocket } from 'ws';

import { backoffDelay, RETRY_INITIAL_MS, RETRY_MAX_MS, SLOW_RETRY_MS } from './backoff.js';
import type { HostFacts, HostTransport, HostTransportStatus } from './types.js';

const CREDENTIAL_SKEW_MS = 30_000;
const CHUNK_SPLIT_BYTES = 256 * 1024;
const DEFAULT_LIVENESS_TIMEOUT_MS = 45_000;
const DEFAULT_WAKE_PROBE_MS = 2_500;
const MAX_OUTBOUND_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_LOOPBACK_RPC_SOCKETS = 48;

export interface ConstructiveTunnelConfig {
  relayUrl: string;
  databaseId: string;
  machineId: string;
  /** Enrollment token (kept sealed on disk; exchanged for short-lived cnc_lane_v1 in memory). */
  enrollmentToken: string;
  /** Loopback Control API base URL (http://127.0.0.1:<port>). */
  daemonBaseUrl: string;
  /** Loopback Control API bearer token. */
  daemonToken: string;
  /** Current host facts supplier. */
  getFacts: () => Promise<HostFacts> | HostFacts;
  reconnectInitialMs?: number;
  reconnectMaxMs?: number;
  /** Longest wait between dials while revoked or replaced. Default 5min. */
  slowRetryMs?: number;
  /** Terminate and reconnect if relay sends zero frames/pings for this long. Default 45s. */
  livenessTimeoutMs?: number;
  /** Max time `wake()` waits for a ping/pong before terminating a half-open socket. Default 2.5s. */
  wakeProbeMs?: number;
  /** Resolver for the relay socket, e.g. one that falls back to the last address that worked. */
  lookup?: LookupFunction;
  /** Explains a failed connection; its text becomes the `unreachable` detail. */
  diagnose?: (relayUrl: string) => Promise<string>;
  logger?: { info?(msg: string): void; warn?(msg: string): void; error?(msg: string): void };
}

export class ConstructiveTunnelTransport implements HostTransport {
  private readonly cfg: ConstructiveTunnelConfig;
  private readonly initialMs: number;
  private readonly maxMs: number;
  private readonly slowRetryMs: number;
  private readonly livenessTimeoutMs: number;
  private readonly wakeProbeMs: number;
  private readonly statusListeners = new Set<
    (status: HostTransportStatus, detail?: string) => void
  >();
  private readonly activeStreams = new Map<string, AbortController>();
  private readonly rpcHttpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: MAX_LOOPBACK_RPC_SOCKETS,
    maxFreeSockets: MAX_LOOPBACK_RPC_SOCKETS,
  });
  private readonly rpcHttpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: MAX_LOOPBACK_RPC_SOCKETS,
    maxFreeSockets: MAX_LOOPBACK_RPC_SOCKETS,
  });

  private _status: HostTransportStatus = 'off';
  private ws: WebSocket | null = null;
  private credential: { value: string; expiresAt: number } | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private livenessTimer: NodeJS.Timeout | null = null;
  private wakeProbeTimer: NodeJS.Timeout | null = null;
  private lastRelayFrameAt = 0;
  private relayActivitySeq = 0;
  private failures = 0;
  private enrollmentRejections = 0;
  /** The relay turned this host away; only `enrolled` clears it. */
  private standing: 'revoked' | 'replaced' | null = null;
  private stopped = true;
  private _ownerId: string | null = null;

  constructor(config: ConstructiveTunnelConfig) {
    this.cfg = config;
    this.initialMs = config.reconnectInitialMs ?? RETRY_INITIAL_MS;
    this.maxMs = config.reconnectMaxMs ?? RETRY_MAX_MS;
    this.slowRetryMs = config.slowRetryMs ?? SLOW_RETRY_MS;
    this.livenessTimeoutMs = config.livenessTimeoutMs ?? DEFAULT_LIVENESS_TIMEOUT_MS;
    this.wakeProbeMs = config.wakeProbeMs ?? DEFAULT_WAKE_PROBE_MS;
  }

  get status(): HostTransportStatus {
    return this._status;
  }

  /** The machine's owner as the relay named it on this connection; null when it did not. */
  get ownerId(): string | null {
    return this._ownerId;
  }

  onStatus(listener: (status: HostTransportStatus, detail?: string) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private setStatus(next: HostTransportStatus, detail?: string): void {
    if (this._status === next && detail === undefined) return;
    this._status = next;
    for (const listener of [...this.statusListeners]) {
      try {
        listener(next, detail);
      } catch {
        // Ignore broken UI listener
      }
    }
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.failures = 0;
    this.enrollmentRejections = 0;
    this.standing = null;
    this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.clearWatchdogs();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.abortAllStreams();
    this.rpcHttpAgent.destroy();
    this.rpcHttpsAgent.destroy();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      await new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close(1000, 'host stopping');
        setTimeout(() => {
          ws.terminate();
          resolve();
        }, 1500).unref?.();
      });
    }
    this.setStatus('off');
  }

  wake(): void {
    if (this.stopped || this.standing) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Probe liveness with a WS ping: after OS sleep/Wi-Fi handoff a half-open
      // TCP socket still reports OPEN. If no pong/frame returns within wakeProbeMs,
      // terminate and reconnect immediately.
      const ws = this.ws;
      const seqBeforeProbe = this.relayActivitySeq;
      this.publishFreshFacts(ws);
      try {
        ws.ping();
      } catch {
        ws.terminate();
        return;
      }
      if (this.wakeProbeTimer) clearTimeout(this.wakeProbeTimer);
      this.wakeProbeTimer = setTimeout(() => {
        this.wakeProbeTimer = null;
        if (this.ws === ws && this.relayActivitySeq === seqBeforeProbe) {
          this.cfg.logger?.warn?.(
            '[host-tunnel] wake probe timed out on half-open socket; reconnecting',
          );
          ws.terminate();
        }
      }, this.wakeProbeMs);
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      // Drop any stalled TLS/WS handshake (e.g. from captive portal / blackholed TCP):
      // its close event would dial again only after the usual backoff.
      const stalled = this.ws;
      this.ws = null;
      stalled.terminate();
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.failures = 0;
    this.connect();
  }

  private clearWatchdogs(): void {
    if (this.livenessTimer) {
      clearInterval(this.livenessTimer);
      this.livenessTimer = null;
    }
    if (this.wakeProbeTimer) {
      clearTimeout(this.wakeProbeTimer);
      this.wakeProbeTimer = null;
    }
  }

  private startLivenessWatchdog(ws: WebSocket): void {
    this.clearWatchdogs();
    this.lastRelayFrameAt = Date.now();
    const checkEvery = Math.max(250, Math.min(10_000, Math.floor(this.livenessTimeoutMs / 3)));
    this.livenessTimer = setInterval(() => {
      if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastRelayFrameAt > this.livenessTimeoutMs) {
        this.cfg.logger?.warn?.(
          `[host-tunnel] no relay activity for ${Date.now() - this.lastRelayFrameAt}ms; terminating zombie socket`,
        );
        ws.terminate();
      }
    }, checkEvery);
    this.livenessTimer.unref?.();
  }

  updateFacts(facts: HostFacts): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'host_facts', facts });
    }
  }

  private publishFreshFacts(ws: WebSocket): void {
    void Promise.resolve()
      .then(() => this.cfg.getFacts())
      .then((facts) => {
        if (this.stopped || this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        this.send({ type: 'host_facts', facts });
      })
      .catch(() => {});
  }

  private presentedSecret(): string {
    const held = this.credential;
    if (held && held.expiresAt * 1000 > Date.now() + CREDENTIAL_SKEW_MS) {
      return held.value;
    }
    this.credential = null;
    return this.cfg.enrollmentToken;
  }

  private send(frame: TunnelFrame): void {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(encodeTunnelFrame(frame));
    }
  }

  /** Waits while the relay socket is backed up, so a slow uplink never grows unbounded RAM. */
  private async uplinkRoom(signal: AbortSignal): Promise<void> {
    while (
      !signal.aborted &&
      this.ws &&
      this.ws.readyState === WebSocket.OPEN &&
      this.ws.bufferedAmount > MAX_OUTBOUND_BUFFER_BYTES
    ) {
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  private abortAllStreams(): void {
    for (const ac of this.activeStreams.values()) {
      ac.abort();
    }
    this.activeStreams.clear();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    const delay = this.standing
      ? backoffDelay(0, this.slowRetryMs, this.slowRetryMs)
      : backoffDelay(this.failures, this.initialMs, this.maxMs);
    this.failures++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private turnedAway(standing: 'revoked' | 'replaced', detail: string): void {
    this.standing = standing;
    this.credential = null;
    this.setStatus(standing, detail);
  }

  private explainFailure(cause: string | undefined): void {
    if (!this.cfg.diagnose) return;
    void this.cfg
      .diagnose(this.cfg.relayUrl)
      .then((detail) => {
        if (this.stopped || this.standing || this._status === 'online') return;
        this.setStatus('unreachable', cause ? `${detail} [${cause}]` : detail);
      })
      .catch(() => {});
  }

  private connect(): void {
    if (this.stopped) return;
    this._ownerId = null;
    if (!this.standing) this.setStatus('connecting');

    let url: URL;
    try {
      url = new URL(TUNNEL_HOST_CONNECT_PATH, this.cfg.relayUrl);
      if (url.protocol === 'https:') url.protocol = 'wss:';
      if (url.protocol === 'http:') url.protocol = 'ws:';
    } catch (err) {
      this.setStatus('unreachable', err instanceof Error ? err.message : String(err));
      return;
    }

    const handshakeTimeout = Math.min(10_000, Math.max(1_000, this.livenessTimeoutMs));
    const secret = this.presentedSecret();
    const ws = new WebSocket(url, {
      handshakeTimeout,
      ...(this.cfg.lookup ? { lookup: this.cfg.lookup } : {}),
      headers: {
        authorization: `Bearer ${secret}`,
        [HEADER_MACHINE_ID]: this.cfg.machineId,
        [HEADER_MACHINE_DATABASE]: this.cfg.databaseId,
      },
    });
    this.ws = ws;
    let refused = false;
    let failure: string | undefined;

    ws.on('unexpected-response', (_req, res) => {
      if (this.ws !== ws) return;
      const status = res.statusCode ?? 0;
      failure = `relay HTTP ${status}`;
      // A 403 is about the database, not about this machine's credential.
      if (status === 401) {
        refused = true;
        // A refused lane credential says nothing about the enrollment token, so
        // drop it; revoke only when the token itself is refused twice in a row.
        if (secret !== this.cfg.enrollmentToken) {
          this.credential = null;
        } else if (++this.enrollmentRejections >= 2 && this.standing !== 'revoked') {
          this.turnedAway('revoked', `relay refused credentials (HTTP ${status})`);
        }
      }
      ws.terminate();
    });

    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.startLivenessWatchdog(ws);
    });

    ws.on('pong', () => {
      if (this.ws !== ws) return;
      this.lastRelayFrameAt = Date.now();
      this.relayActivitySeq++;
    });

    ws.on('message', (raw) => {
      if (this.ws !== ws) return;
      this.lastRelayFrameAt = Date.now();
      this.relayActivitySeq++;
      let frame: TunnelFrame;
      try {
        frame = decodeTunnelFrame(raw.toString());
      } catch (err) {
        this.cfg.logger?.warn?.(
          `[host-tunnel] bad frame from relay: ${err instanceof Error ? err.message : String(err)}`,
        );
        return;
      }
      this.handleFrame(frame);
    });

    ws.on('error', (err) => {
      failure ??= err.message;
    });

    ws.on('close', (code, reasonBuf) => {
      if (this.ws !== ws) return;
      // Only consecutive refusals revoke: any other ending starts the count over.
      if (!refused) this.enrollmentRejections = 0;
      this.clearWatchdogs();
      this.ws = null;
      this._ownerId = null;
      this.abortAllStreams();
      if (this.stopped) return;

      const reason = reasonBuf.toString('utf8') || undefined;
      if (code === TUNNEL_CLOSE_REPLACED) {
        this.turnedAway('replaced', reason ?? 'another host instance connected for this machine');
      } else if (code === TUNNEL_CLOSE_FORBIDDEN) {
        this.turnedAway('revoked', reason ?? 'machine enrollment revoked');
      } else if (!this.standing) {
        this.setStatus('unreachable', reason ?? failure);
        this.explainFailure(reason ?? failure);
      }
      this.scheduleReconnect();
    });
  }

  private handleFrame(frame: TunnelFrame): void {
    switch (frame.type) {
    case 'enrolled': {
      this.credential = { value: frame.credential, expiresAt: frame.expiresAt };
      this.failures = 0;
      this.enrollmentRejections = 0;
      this.standing = null;
      this._ownerId = frame.ownerId ?? null;
      this.setStatus('online');
      if (this.ws) {
        this.publishFreshFacts(this.ws);
      }
      return;
    }
    case 'ping':
      this.send({ type: 'pong', ts: frame.ts });
      return;
    case 'stream_cancel': {
      const ac = this.activeStreams.get(frame.streamId);
      if (ac) {
        this.activeStreams.delete(frame.streamId);
        ac.abort();
      }
      return;
    }
    case 'stream_open': {
      void this.handleStreamOpen(frame);
      return;
    }
    default:
      return;
    }
  }

  private async handleStreamOpen(
    frame: Extract<TunnelFrame, { type: 'stream_open' }>,
  ): Promise<void> {
    const ac = new AbortController();
    this.activeStreams.set(frame.streamId, ac);

    try {
      const headers: Record<string, string> = {};
      for (const [rawKey, val] of Object.entries(frame.headers ?? {})) {
        const key = rawKey.toLowerCase();
        if (
          key === 'origin' ||
          key === 'referer' ||
          key === 'host' ||
          key === 'authorization' ||
          key === 'cookie' ||
          key.startsWith('sec-fetch-')
        ) {
          continue;
        }
        headers[key] = val;
      }
      headers.authorization = `Bearer ${this.cfg.daemonToken}`;
      headers['x-constructive-remote'] = '1';
      headers['x-constructive-client-id'] = frame.clientId;
      let body: Uint8Array | string | undefined;
      if (frame.body !== undefined) {
        body = frame.encoding === 'base64' ? Buffer.from(frame.body, 'base64') : frame.body;
      }

      const targetUrl = new URL(`${this.cfg.daemonBaseUrl}${frame.path}`);
      if (frame.kind === 'rpc') {
        await this.proxyLoopbackRpc(frame, targetUrl, headers, body, ac);
        return;
      }

      const res = await fetch(targetUrl, {
        method: frame.method,
        headers,
        body: body as RequestInit['body'],
        signal: ac.signal,
      });

      const resHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        resHeaders[key.toLowerCase()] = value;
      });
      this.send({
        type: 'res_head',
        streamId: frame.streamId,
        status: res.status,
        headers: resHeaders,
      });

      const contentType = (resHeaders['content-type'] ?? '').toLowerCase();
      const isText =
        frame.kind === 'sse' ||
        contentType.startsWith('application/json') ||
        contentType.startsWith('text/');

      if (res.body) {
        const reader = res.body.getReader();
        const decoder = isText ? new TextDecoder('utf-8') : null;
        try {
          while (!ac.signal.aborted) {
            await this.uplinkRoom(ac.signal);
            if (ac.signal.aborted) break;
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            if (decoder) {
              const text = decoder.decode(value, { stream: true });
              if (text.length > 0) {
                for (let i = 0; i < text.length; i += CHUNK_SPLIT_BYTES) {
                  this.send({
                    type: 'stream_data',
                    streamId: frame.streamId,
                    data: text.slice(i, i + CHUNK_SPLIT_BYTES),
                    encoding: 'utf8',
                  });
                }
              }
            } else {
              const buf = Buffer.from(value);
              for (let i = 0; i < buf.length; i += CHUNK_SPLIT_BYTES) {
                this.send({
                  type: 'stream_data',
                  streamId: frame.streamId,
                  data: buf.subarray(i, i + CHUNK_SPLIT_BYTES).toString('base64'),
                  encoding: 'base64',
                });
              }
            }
          }
          if (decoder && !ac.signal.aborted) {
            const tail = decoder.decode();
            if (tail.length > 0) {
              this.send({
                type: 'stream_data',
                streamId: frame.streamId,
                data: tail,
                encoding: 'utf8',
              });
            }
          }
        } finally {
          void reader.cancel().catch(() => {});
        }
      }

      if (!ac.signal.aborted) {
        this.send({ type: 'stream_end', streamId: frame.streamId });
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        this.send({
          type: 'stream_reset',
          streamId: frame.streamId,
          code: 'DAEMON_ERROR',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      this.activeStreams.delete(frame.streamId);
    }
  }

  /**
   * Executes a loopback RPC against `HostHttpServer` through a bounded keep-alive
   * `http.Agent` (max 48 sockets at work) so thundering-herd bursts (e.g. 500+ concurrent
   * remote RPCs) reuse warm loopback connections and never overflow macOS SOMAXCONN.
   */
  private proxyLoopbackRpc(
    frame: Extract<TunnelFrame, { type: 'stream_open' }>,
    targetUrl: URL,
    headers: Record<string, string>,
    body: Uint8Array | string | undefined,
    ac: AbortController,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const isHttps = targetUrl.protocol === 'https:';
      const mod = isHttps ? https : http;
      const agent = isHttps ? this.rpcHttpsAgent : this.rpcHttpAgent;
      const payloadBuf =
        body === undefined
          ? undefined
          : typeof body === 'string'
            ? Buffer.from(body, 'utf8')
            : Buffer.from(body);
      if (payloadBuf !== undefined && !headers['content-length']) {
        headers['content-length'] = String(payloadBuf.byteLength);
      }

      const req = mod.request(
        {
          protocol: targetUrl.protocol,
          hostname: targetUrl.hostname,
          port: targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method: frame.method,
          headers,
          agent,
        },
        (res) => {
          const resHeaders: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined) continue;
            resHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : v;
          }
          this.send({
            type: 'res_head',
            streamId: frame.streamId,
            status: res.statusCode ?? 502,
            headers: resHeaders,
          });

          const contentType = (resHeaders['content-type'] ?? '').toLowerCase();
          const isText =
            contentType.startsWith('application/json') || contentType.startsWith('text/');
          const decoder = isText ? new TextDecoder('utf-8') : null;

          res.on('data', (chunk: Buffer) => {
            if (ac.signal.aborted || chunk.length === 0) return;
            if (decoder) {
              const text = decoder.decode(chunk, { stream: true });
              for (let i = 0; i < text.length; i += CHUNK_SPLIT_BYTES) {
                this.send({
                  type: 'stream_data',
                  streamId: frame.streamId,
                  data: text.slice(i, i + CHUNK_SPLIT_BYTES),
                  encoding: 'utf8',
                });
              }
            } else {
              for (let i = 0; i < chunk.length; i += CHUNK_SPLIT_BYTES) {
                this.send({
                  type: 'stream_data',
                  streamId: frame.streamId,
                  data: chunk.subarray(i, i + CHUNK_SPLIT_BYTES).toString('base64'),
                  encoding: 'base64',
                });
              }
            }
            res.pause();
            // A held answer lends its place out, or 48 of them would keep an interrupt waiting.
            agent.maxSockets++;
            void this.uplinkRoom(ac.signal).then(() => {
              agent.maxSockets--;
              res.resume();
            });
          });

          res.on('end', () => {
            if (!ac.signal.aborted) {
              if (decoder) {
                const tail = decoder.decode();
                if (tail.length > 0) {
                  this.send({
                    type: 'stream_data',
                    streamId: frame.streamId,
                    data: tail,
                    encoding: 'utf8',
                  });
                }
              }
              this.send({ type: 'stream_end', streamId: frame.streamId });
            }
            resolve();
          });

          res.on('error', reject);
        },
      );

      const onAbort = () => {
        req.destroy();
        resolve();
      };
      if (ac.signal.aborted) {
        onAbort();
        return;
      }
      ac.signal.addEventListener('abort', onAbort, { once: true });

      req.on('error', (err) => {
        ac.signal.removeEventListener('abort', onAbort);
        if (ac.signal.aborted) resolve();
        else reject(err);
      });
      req.on('close', () => {
        ac.signal.removeEventListener('abort', onAbort);
      });

      if (payloadBuf !== undefined) {
        req.end(payloadBuf);
      } else {
        req.end();
      }
    });
  }
}
