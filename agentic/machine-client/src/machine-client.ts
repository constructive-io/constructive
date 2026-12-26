// High-level factory for creating a portable Constructive v2 machine client
// with explicit transport and authorization injection.

import type { BridgeConnectionState, HostBridge, HostEvent } from './host-types';
import {
  type OfflineHistoryReader,
  RemoteHostBridge,
  type WebSocketFactory
} from './remote-host-bridge';
import type {
  OpenTerminalOptions,
  Terminal,
  TerminalHandlers,
  TerminalList,
  TerminalSize
} from './terminal';

export interface MachineClientTransport {
  /** Base HTTP(S) or WS(S) URL of the machine-relay (or loopback daemon when `local: true`). */
  relayUrl: string;
  databaseId: string;
  machineId: string;
  label?: string;
  /** True only for a direct loopback host connection. */
  local?: boolean;
  /** Optional fanout topic filter for the event stream. */
  topic?: string;
  /** Capabilities the host must advertise before streaming attaches. */
  requiredCapabilities?: readonly string[];
  /** Override fetch implementation (defaults to globalThis.fetch). */
  fetchFn?: typeof fetch;
  /** Override WebSocket factory (defaults to globalThis.WebSocket). */
  createWebSocket?: WebSocketFactory;
  reconnectInitialMs?: number;
  reconnectMaxMs?: number;
  /** Optional read-only history fallback when the host is offline. */
  offlineReader?: OfflineHistoryReader;
}

export interface MachineClientAuthorization {
  /** Returns bearer credential (`apiKey ?? accessToken`). */
  getBearer: () => Promise<string | null> | string | null;
  /** Optional hook invoked when relay rejects auth with HTTP 401 or WS 4001. */
  onAuthRefused?: (message: string) => void;
}

export interface MachineClientOptions {
  transport: MachineClientTransport;
  authorization: MachineClientAuthorization;
  /** Optional hook invoked when the host lacks one or more `transport.requiredCapabilities`. */
  onUnsupportedCapability?: (missing: string[], message: string) => void;
}

export interface MachineClientSubscriptionHandlers {
  onEvent?: (event: HostEvent) => void;
  onGap?: () => void;
  onConnectionChange?: (state: BridgeConnectionState) => void;
}

export interface MachineClient extends HostBridge {
  /** Capabilities advertised by the host's latest facts, if known. */
  readonly negotiatedCapabilities: readonly string[];
  /** Returns true when the host advertises `capability`. */
  hasCapability(capability: string): boolean;
  /** Throws UnsupportedCapabilityError if any required capability is missing. */
  assertCapabilities(required: readonly string[]): void;
  /** Subscribe to events, gaps, and/or connection state changes with one unsubscribe handle. */
  subscribe(handlers: MachineClientSubscriptionHandlers): () => void;
  /** The shells and commands this machine offers, and its terminal sessions. */
  listTerminals(): Promise<TerminalList>;
  /** Starts a shell or a stored command. */
  openTerminal(options: OpenTerminalOptions, handlers: TerminalHandlers): Promise<Terminal>;
  /** Shows a session that already runs, and takes over the typing. */
  attachTerminal(id: string, size: TerminalSize, handlers: TerminalHandlers): Promise<Terminal>;
  /** Alias for `dispose()` — cleanly disconnects stream and timers. */
  close(): void;
}

export function createMachineClient(options: MachineClientOptions): MachineClient {
  const { transport, authorization, onUnsupportedCapability } = options;
  const bridge = new RemoteHostBridge({
    relayUrl: transport.relayUrl,
    databaseId: transport.databaseId,
    machineId: transport.machineId,
    label: transport.label ?? transport.machineId,
    local: transport.local,
    topic: transport.topic,
    requiredCapabilities: transport.requiredCapabilities,
    onUnsupportedCapability,
    fetchFn: transport.fetchFn,
    createWebSocket: transport.createWebSocket,
    reconnectInitialMs: transport.reconnectInitialMs,
    reconnectMaxMs: transport.reconnectMaxMs,
    offlineReader: transport.offlineReader,
    getBearer: authorization.getBearer,
    onAuthRefused: authorization.onAuthRefused
  });

  const subscribe = (handlers: MachineClientSubscriptionHandlers): (() => void) => {
    const unsubs: Array<() => void> = [];
    if (handlers.onEvent) unsubs.push(bridge.onEvent(handlers.onEvent));
    if (handlers.onGap) unsubs.push(bridge.onGap(handlers.onGap));
    if (handlers.onConnectionChange) {
      unsubs.push(bridge.onConnectionChange(handlers.onConnectionChange));
    }
    return () => {
      for (const unsub of unsubs) unsub();
    };
  };

  return Object.assign(bridge, { subscribe });
}
