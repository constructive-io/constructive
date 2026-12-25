// The /v2/ reverse-tunnel wire protocol: an agent-agnostic multiplexed HTTP-RPC
// and SSE/event-stream tunnel over a single outbound WebSocket from a host
// daemon to the relay.
//
// Zero agent, prompt, approval, or LLM concepts belong here. The relay
// authenticates host and client credentials against tenant SQL/RLS, and
// multiplexes opaque HTTP/SSE streams between N authorized clients and the
// host's local loopback Control API.
//
// No Node built-in imports: imported by browsers (Web/PWA), Electron, Node host
// daemons, and machine-relay alike.

export const TUNNEL_HOST_CONNECT_PATH = '/v2/machines/connect';
export const TUNNEL_SUBPROTOCOL = 'constructive.tunnel.v2';

/** WebSocket close codes with explicit operational semantics. */
export const TUNNEL_CLOSE_UNAUTHORIZED = 4001;
export const TUNNEL_CLOSE_FORBIDDEN = 4003;
export const TUNNEL_CLOSE_OFFLINE = 4004;
export const TUNNEL_CLOSE_REPLACED = 4409;
export const TUNNEL_CLOSE_BACKPRESSURE = 4429;

/** Safety caps enforced at encode/decode and relay boundaries. */
export const MAX_HOST_FACTS_BYTES = 64 * 1024;
export const MAX_TUNNEL_CHUNK_BYTES = 2 * 1024 * 1024;
export const MAX_TUNNEL_STREAMS_PER_HOST = 512;
export const MAX_TUNNEL_ROUTE_PATH_LEN = 4096;

/** Client RPC path routed through the relay to a connected v2 host. */
export const tunnelRpcPath = (databaseId: string, machineId: string, routePath: string): string => {
  const clean = routePath.startsWith('/') ? routePath : `/${routePath}`;
  return `/v2/databases/${encodeURIComponent(databaseId)}/machines/${encodeURIComponent(machineId)}/rpc${clean}`;
};

/** Optional query parameters for {@link tunnelStreamPath}. */
export interface TunnelStreamPathOptions {
  /** Resume event replay strictly after this monotonic sequence cursor. */
  after?: number;
  /** Optional fanout topic filter (e.g. 'chat'). */
  topic?: string;
}

/** Client live event stream path (SSE or WebSocket upgrade) on the relay. */
export const tunnelStreamPath = (
  databaseId: string,
  machineId: string,
  options?: TunnelStreamPathOptions
): string => {
  const base = `/v2/databases/${encodeURIComponent(databaseId)}/machines/${encodeURIComponent(machineId)}/stream`;
  if (!options) return base;
  const params = new URLSearchParams();
  if (
    typeof options.after === 'number' &&
    Number.isSafeInteger(options.after) &&
    options.after > 0
  ) {
    params.set('after', String(options.after));
  }
  if (typeof options.topic === 'string' && options.topic.trim().length > 0) {
    params.set('topic', options.topic.trim());
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
};

/** Client liveness & metadata status probe path on the relay. */
export const tunnelStatusPath = (databaseId: string, machineId: string): string =>
  `/v2/databases/${encodeURIComponent(databaseId)}/machines/${encodeURIComponent(machineId)}/status`;

/** Subprotocol list for browser WebSocket stream clients (keeps token out of URL). */
export const tunnelSubprotocols = (credential: string): [string, string] => [
  TUNNEL_SUBPROTOCOL,
  credential
];

/** Extract bearer credential from Sec-WebSocket-Protocol header for v2 stream clients. */
export function tunnelCredentialFromSubprotocols(header: string | undefined): string | null {
  if (!header) return null;
  const values = header.split(',').map(value => value.trim());
  if (values.length !== 2 || values[0] !== TUNNEL_SUBPROTOCOL || !values[1]) return null;
  return values[1];
}

/**
 * The two id segments of a tunnel URL, percent-decoded. Null on a malformed
 * escape (`%zz`): a path that does not parse is not a tunnel route, and the
 * parsers run on unauthenticated input, so they answer null rather than throw.
 */
function decodeMachineAddress(
  databaseId: string,
  machineId: string
): { databaseId: string; machineId: string } | null {
  try {
    return {
      databaseId: decodeURIComponent(databaseId),
      machineId: decodeURIComponent(machineId)
    };
  } catch (err) {
    if (err instanceof URIError) return null;
    throw err;
  }
}

/** Encoded size in bytes: the caps bound memory and wire size, not UTF-16 units. */
const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).length;

export interface ParsedTunnelRpcPath {
  databaseId: string;
  machineId: string;
  routePath: string;
}

export function parseTunnelRpcPath(pathname: string): ParsedTunnelRpcPath | null {
  const match = /^\/v2\/databases\/([^/]+)\/machines\/([^/]+)\/rpc(\/.*)$/.exec(pathname);
  if (!match) return null;
  const routePath = match[3];
  if (!isSafeTunnelRoutePath(routePath)) return null;
  const ids = decodeMachineAddress(match[1], match[2]);
  return ids ? { ...ids, routePath } : null;
}

export function parseTunnelStreamPath(
  pathname: string
): { databaseId: string; machineId: string } | null {
  const match = /^\/v2\/databases\/([^/]+)\/machines\/([^/]+)\/stream$/.exec(pathname);
  if (!match) return null;
  return decodeMachineAddress(match[1], match[2]);
}

export function parseTunnelStatusPath(
  pathname: string
): { databaseId: string; machineId: string } | null {
  const match = /^\/v2\/databases\/([^/]+)\/machines\/([^/]+)\/status$/.exec(pathname);
  if (!match) return null;
  return decodeMachineAddress(match[1], match[2]);
}

/** Validate an internal daemon route path (pathname + optional query). */
export function isSafeTunnelRoutePath(routePath: string): boolean {
  if (
    typeof routePath !== 'string' ||
    routePath.length === 0 ||
    routePath.length > MAX_TUNNEL_ROUTE_PATH_LEN
  ) {
    return false;
  }
  if (!routePath.startsWith('/') || routePath.startsWith('//')) return false;
  // Disallow ASCII control characters and raw whitespace
  if (/\s/.test(routePath)) return false;
  for (let i = 0; i < routePath.length; i++) {
    const code = routePath.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  const qIndex = routePath.indexOf('?');
  const pathOnly = qIndex >= 0 ? routePath.slice(0, qIndex) : routePath;
  let decoded = pathOnly;
  try {
    decoded = decodeURIComponent(pathOnly);
  } catch {
    return false;
  }
  if (/(?:^|\/)\.\.(?:\/|$)/.test(pathOnly) || /(?:^|\/)\.\.(?:\/|$)/.test(decoded)) {
    return false;
  }
  return true;
}

/** Hop-by-hop and credential headers that must never cross the tunnel boundary. */
const BLOCKED_TUNNEL_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'host',
  'origin',
  'referer',
  'connection',
  'keep-alive',
  'upgrade',
  'transfer-encoding',
  'te',
  'trailer',
  'sec-fetch-site',
  'sec-fetch-mode',
  'sec-fetch-dest',
  'sec-fetch-user',
  'sec-websocket-key',
  'sec-websocket-protocol',
  'sec-websocket-version',
  'sec-websocket-extensions',
  'x-machine-id',
  'x-machine-database',
  'x-constructive-remote',
  'x-constructive-client-id'
]);

/** Filter a header map down to safe lowercase string pairs allowed across the tunnel. */
export function sanitizeTunnelHeaders(
  headers: Record<string, string | string[] | undefined> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.toLowerCase();
    if (!key || BLOCKED_TUNNEL_HEADERS.has(key)) continue;
    if (!/^[a-z0-9-]+$/.test(key)) continue;
    const val = Array.isArray(rawVal) ? rawVal.join(', ') : rawVal;
    if (typeof val !== 'string' || val.includes('\r') || val.includes('\n') || val.includes('\0')) continue;
    out[key] = val;
  }
  return out;
}

export type TunnelHostKind = 'desktop' | 'headless';

export interface TunnelWorkspaceFact {
  id: string;
  name: string;
  cwd: string;
}

export interface TunnelHostFacts {
  hostname: string;
  platform: string;
  arch: string;
  version: string;
  kind: TunnelHostKind;
  workspaces?: TunnelWorkspaceFact[];
  capabilities?: string[];
}

/**
 * Response body of `GET /v2/databases/:databaseId/machines/:machineId/status`.
 * Mirrors the relay status probe payload.
 */
export interface TunnelMachineStatus {
  online: boolean;
  machineId: string;
  facts: TunnelHostFacts | null;
  connectedAt: string | null;
  activeStreams: number;
  viewerCount: number;
}

/** Return true when `facts` advertises `capability`. */
export function hasTunnelCapability(
  facts: TunnelHostFacts | null | undefined,
  capability: string
): boolean {
  if (!facts || !Array.isArray(facts.capabilities)) return false;
  return facts.capabilities.includes(capability);
}

/** Return any required capabilities missing from `facts`. */
export function missingTunnelCapabilities(
  facts: TunnelHostFacts | null | undefined,
  required: readonly string[]
): string[] {
  if (required.length === 0) return [];
  const advertised = new Set(facts?.capabilities ?? []);
  return required.filter(cap => !advertised.has(cap));
}

/** Validate and normalize one `/v2/.../status` JSON payload. */
export function parseTunnelMachineStatus(raw: unknown): TunnelMachineStatus {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('machine-protocol: tunnel status payload must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.online !== 'boolean') {
    throw new Error('machine-protocol: tunnel status missing boolean online');
  }
  if (!isNonEmptyString(obj.machineId)) {
    throw new Error('machine-protocol: tunnel status missing machineId');
  }
  if (obj.facts !== null && obj.facts !== undefined) {
    assertHostFacts(obj.facts);
  }
  if (obj.connectedAt !== null && obj.connectedAt !== undefined && typeof obj.connectedAt !== 'string') {
    throw new Error('machine-protocol: tunnel status connectedAt must be string or null');
  }
  const activeStreams = obj.activeStreams ?? 0;
  if (typeof activeStreams !== 'number' || !Number.isInteger(activeStreams) || activeStreams < 0) {
    throw new Error('machine-protocol: tunnel status activeStreams must be a non-negative integer');
  }
  const viewerCount = obj.viewerCount ?? 0;
  if (typeof viewerCount !== 'number' || !Number.isInteger(viewerCount) || viewerCount < 0) {
    throw new Error('machine-protocol: tunnel status viewerCount must be a non-negative integer');
  }
  return {
    online: obj.online,
    machineId: obj.machineId,
    facts: (obj.facts ?? null) as TunnelHostFacts | null,
    connectedAt: (obj.connectedAt ?? null) as string | null,
    activeStreams,
    viewerCount
  };
}

export type TunnelStreamKind = 'rpc' | 'sse';
export type TunnelPayloadEncoding = 'utf8' | 'base64';

/** Relay → Host: enrollment/credential exchange completed. */
export interface TunnelEnrolledFrame {
  type: 'enrolled';
  machineId: string;
  /** The identity the machine itself acts as. */
  principalId: string;
  /**
   * The user who owns the machine, as the platform has it now. Compare it with
   * a call's `clientId` to tell the owner from anyone else. A relay from before
   * this field leaves it out; treat that as "owner unknown", never as a match.
   */
  ownerId?: string;
  credential: string;
  expiresAt: number;
}

/** Host → Relay: advertise non-secret host metadata for machines.facts. */
export interface TunnelHostFactsFrame {
  type: 'host_facts';
  facts: TunnelHostFacts;
}

/** Relay → Host: open a multiplexed RPC or SSE stream against the host Control API. */
export interface TunnelStreamOpenFrame {
  type: 'stream_open';
  streamId: string;
  clientId: string;
  kind: TunnelStreamKind;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  encoding?: TunnelPayloadEncoding;
}

/** Relay → Host: cancel an active stream (client disconnected or timed out). */
export interface TunnelStreamCancelFrame {
  type: 'stream_cancel';
  streamId: string;
  reason?: string;
}

/** Host → Relay: HTTP response status and headers for an open stream. */
export interface TunnelResponseHeadFrame {
  type: 'res_head';
  streamId: string;
  status: number;
  headers?: Record<string, string>;
}

/** Host → Relay: chunk of response body or SSE event payload. */
export interface TunnelStreamDataFrame {
  type: 'stream_data';
  streamId: string;
  data: string;
  encoding?: TunnelPayloadEncoding;
}

/** Host → Relay: graceful end of stream. */
export interface TunnelStreamEndFrame {
  type: 'stream_end';
  streamId: string;
}

/** Host → Relay: abnormal termination of one logical stream. */
export interface TunnelStreamResetFrame {
  type: 'stream_reset';
  streamId: string;
  code: string;
  message?: string;
}

/** Relay → Host: keepalive ping. */
export interface TunnelPingFrame {
  type: 'ping';
  ts: number;
}

/** Host → Relay: keepalive pong. */
export interface TunnelPongFrame {
  type: 'pong';
  ts: number;
}

/** Relay → Host: protocol/operational error notice. */
export interface TunnelErrorFrame {
  type: 'error';
  code: string;
  message: string;
  streamId?: string;
}

export type TunnelFrame =
  | TunnelEnrolledFrame
  | TunnelHostFactsFrame
  | TunnelStreamOpenFrame
  | TunnelStreamCancelFrame
  | TunnelResponseHeadFrame
  | TunnelStreamDataFrame
  | TunnelStreamEndFrame
  | TunnelStreamResetFrame
  | TunnelPingFrame
  | TunnelPongFrame
  | TunnelErrorFrame;

const TUNNEL_FRAME_TYPES = new Set<string>([
  'enrolled',
  'host_facts',
  'stream_open',
  'stream_cancel',
  'res_head',
  'stream_data',
  'stream_end',
  'stream_reset',
  'ping',
  'pong',
  'error'
]);

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function assertOptionalStringMap(v: unknown, label: string): void {
  if (v === undefined) return;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new Error(`machine-protocol: ${label} must be a string record`);
  }
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof k !== 'string' || typeof val !== 'string') {
      throw new Error(`machine-protocol: ${label} entries must be strings`);
    }
  }
}

function assertOptionalEncoding(v: unknown, label: string): void {
  if (v !== undefined && v !== 'utf8' && v !== 'base64') {
    throw new Error(`machine-protocol: ${label} must be 'utf8' or 'base64'`);
  }
}

function assertHostFacts(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error("machine-protocol: 'host_facts' frame facts must be an object");
  }
  const f = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(f.hostname) ||
    !isNonEmptyString(f.platform) ||
    !isNonEmptyString(f.arch) ||
    !isNonEmptyString(f.version)
  ) {
    throw new Error("machine-protocol: 'host_facts' missing hostname/platform/arch/version");
  }
  if (f.kind !== 'desktop' && f.kind !== 'headless') {
    throw new Error("machine-protocol: 'host_facts' kind must be 'desktop' or 'headless'");
  }
  if (f.workspaces !== undefined) {
    if (!Array.isArray(f.workspaces)) {
      throw new Error("machine-protocol: 'host_facts' workspaces must be an array");
    }
    for (const ws of f.workspaces) {
      if (
        typeof ws !== 'object' ||
        ws === null ||
        Array.isArray(ws) ||
        !isNonEmptyString((ws as Record<string, unknown>).id) ||
        !isNonEmptyString((ws as Record<string, unknown>).name) ||
        !isNonEmptyString((ws as Record<string, unknown>).cwd)
      ) {
        throw new Error("machine-protocol: 'host_facts' workspace entry is malformed");
      }
    }
  }
  if (f.capabilities !== undefined) {
    if (!Array.isArray(f.capabilities) || !f.capabilities.every(isNonEmptyString)) {
      throw new Error("machine-protocol: 'host_facts' capabilities must be non-empty strings");
    }
  }
  const serialized = JSON.stringify(raw);
  if (utf8ByteLength(serialized) > MAX_HOST_FACTS_BYTES) {
    throw new Error(
      `machine-protocol: 'host_facts' exceeds ${MAX_HOST_FACTS_BYTES} bytes`
    );
  }
}

function assertStreamDataSize(data: string): void {
  if (utf8ByteLength(data) > MAX_TUNNEL_CHUNK_BYTES) {
    throw new Error(`machine-protocol: 'stream_data' chunk exceeds ${MAX_TUNNEL_CHUNK_BYTES}`);
  }
}

export function encodeTunnelFrame(frame: TunnelFrame): string {
  if (frame.type === 'host_facts') {
    assertHostFacts(frame.facts);
  } else if (frame.type === 'stream_data') {
    assertStreamDataSize(frame.data);
  }
  return JSON.stringify(frame);
}

/** Decode and strictly validate one /v2/ tunnel WebSocket text frame. */
export function decodeTunnelFrame(raw: string): TunnelFrame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `machine-protocol: tunnel frame is not JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('machine-protocol: tunnel frame is not an object');
  }
  const frame = parsed as Record<string, unknown>;
  const type = frame.type;
  if (typeof type !== 'string' || !TUNNEL_FRAME_TYPES.has(type)) {
    throw new Error(`machine-protocol: unknown tunnel frame type '${String(type)}'`);
  }

  switch (type) {
  case 'enrolled':
    if (
      !isNonEmptyString(frame.machineId) ||
      !isNonEmptyString(frame.principalId) ||
      (frame.ownerId !== undefined && !isNonEmptyString(frame.ownerId)) ||
      !isNonEmptyString(frame.credential) ||
      typeof frame.expiresAt !== 'number'
    ) {
      throw new Error("machine-protocol: 'enrolled' tunnel frame is malformed");
    }
    break;
  case 'host_facts':
    assertHostFacts(frame.facts);
    break;
  case 'stream_open':
    if (!isNonEmptyString(frame.streamId) || !isNonEmptyString(frame.clientId)) {
      throw new Error("machine-protocol: 'stream_open' missing streamId/clientId");
    }
    if (frame.kind !== 'rpc' && frame.kind !== 'sse') {
      throw new Error("machine-protocol: 'stream_open' kind must be 'rpc' or 'sse'");
    }
    if (typeof frame.method !== 'string' || !ALLOWED_METHODS.has(frame.method)) {
      throw new Error(`machine-protocol: 'stream_open' invalid method '${String(frame.method)}'`);
    }
    if (typeof frame.path !== 'string' || !isSafeTunnelRoutePath(frame.path)) {
      throw new Error(`machine-protocol: 'stream_open' unsafe path '${String(frame.path)}'`);
    }
    assertOptionalStringMap(frame.headers, "'stream_open' headers");
    if (frame.body !== undefined && typeof frame.body !== 'string') {
      throw new Error("machine-protocol: 'stream_open' body must be a string");
    }
    assertOptionalEncoding(frame.encoding, "'stream_open' encoding");
    break;
  case 'stream_cancel':
    if (!isNonEmptyString(frame.streamId)) {
      throw new Error("machine-protocol: 'stream_cancel' missing streamId");
    }
    if (frame.reason !== undefined && typeof frame.reason !== 'string') {
      throw new Error("machine-protocol: 'stream_cancel' reason must be a string");
    }
    break;
  case 'res_head':
    if (
      !isNonEmptyString(frame.streamId) ||
      typeof frame.status !== 'number' ||
      !Number.isInteger(frame.status) ||
      frame.status < 100 ||
      frame.status > 599
    ) {
      throw new Error("machine-protocol: 'res_head' missing valid streamId/status");
    }
    assertOptionalStringMap(frame.headers, "'res_head' headers");
    break;
  case 'stream_data':
    if (!isNonEmptyString(frame.streamId) || typeof frame.data !== 'string') {
      throw new Error("machine-protocol: 'stream_data' missing streamId/data");
    }
    assertStreamDataSize(frame.data);
    assertOptionalEncoding(frame.encoding, "'stream_data' encoding");
    break;
  case 'stream_end':
    if (!isNonEmptyString(frame.streamId)) {
      throw new Error("machine-protocol: 'stream_end' missing streamId");
    }
    break;
  case 'stream_reset':
    if (!isNonEmptyString(frame.streamId) || !isNonEmptyString(frame.code)) {
      throw new Error("machine-protocol: 'stream_reset' missing streamId/code");
    }
    if (frame.message !== undefined && typeof frame.message !== 'string') {
      throw new Error("machine-protocol: 'stream_reset' message must be a string");
    }
    break;
  case 'ping':
  case 'pong':
    if (typeof frame.ts !== 'number' || !Number.isFinite(frame.ts)) {
      throw new Error(`machine-protocol: '${type}' missing finite ts`);
    }
    break;
  case 'error':
    if (!isNonEmptyString(frame.code) || typeof frame.message !== 'string') {
      throw new Error("machine-protocol: 'error' missing code/message");
    }
    if (frame.streamId !== undefined && !isNonEmptyString(frame.streamId)) {
      throw new Error("machine-protocol: 'error' streamId must be a non-empty string");
    }
    break;
  }

  return frame as unknown as TunnelFrame;
}
