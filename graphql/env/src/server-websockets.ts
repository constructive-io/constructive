import type { ServerWebSocketOptions } from '@constructive-io/graphql-types';
import { parseEnvNumber } from '12factor-env';

type WebSocketKey = keyof ServerWebSocketOptions;

interface Bound {
  min: number;
  max: number;
  env: string;
}

const BOUNDS: Record<WebSocketKey, Bound> = {
  // More often than once a second would spend a query per open socket on it;
  // setTimeout fires at once for delays past 2^31-1 ms.
  credentialRecheckMs: { min: 1000, max: 2_147_483_647, env: 'GRAPHQL_WS_CREDENTIAL_RECHECK_MS' }
};

const KEYS = Object.keys(BOUNDS) as WebSocketKey[];

const assertSetting = (key: WebSocketKey, value: unknown, label: string): number => {
  const { min, max } = BOUNDS[key];
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}`);
  }
  return value as number;
};

/** WebSocket settings set through `GRAPHQL_WS_*`; absent when none is set. */
export const getServerWebSocketEnv = (
  env: NodeJS.ProcessEnv
): ServerWebSocketOptions | undefined => {
  const websockets: ServerWebSocketOptions = {};
  for (const key of KEYS) {
    const { env: name } = BOUNDS[key];
    const raw = env[name];
    if (raw !== undefined) websockets[key] = assertSetting(key, parseEnvNumber(raw), name);
  }
  return Object.keys(websockets).length > 0 ? websockets : undefined;
};

/** Validate every configuration source before the settings reach the server. */
export const normalizeServerWebSockets = (
  websockets: ServerWebSocketOptions | undefined
): Readonly<ServerWebSocketOptions> | undefined => {
  if (websockets === undefined) return undefined;
  if (typeof websockets !== 'object' || websockets === null || Array.isArray(websockets)) {
    throw new Error('server.websockets must be an object');
  }
  for (const key of Object.keys(websockets)) {
    if (!(KEYS as string[]).includes(key)) {
      throw new Error(`server.websockets contains unsupported setting '${key}'`);
    }
  }
  const normalized: ServerWebSocketOptions = {};
  for (const key of KEYS) {
    const value = websockets[key];
    if (value !== undefined) normalized[key] = assertSetting(key, value, `server.websockets.${key}`);
  }
  return Object.freeze(normalized);
};
