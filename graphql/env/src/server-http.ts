import type { ServerHttpOptions } from '@constructive-io/graphql-types';
import { parseEnvNumber } from '12factor-env';

type HttpKey = keyof ServerHttpOptions;

interface Bound {
  min: number;
  max: number;
  env: string;
}

const BOUNDS: Record<HttpKey, Bound> = {
  // A day at most: Node adds a buffer to this, and setTimeout fires at once for
  // delays past 2^31-1 ms, which would close every idle connection immediately.
  keepAliveTimeoutMs: { min: 0, max: 86_400_000, env: 'GRAPHQL_KEEP_ALIVE_TIMEOUT_MS' }
};

const KEYS = Object.keys(BOUNDS) as HttpKey[];

const assertSetting = (key: HttpKey, value: unknown, label: string): number => {
  const { min, max } = BOUNDS[key];
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}`);
  }
  return value as number;
};

/** HTTP settings set through `GRAPHQL_KEEP_ALIVE_*`; absent when none is set. */
export const getServerHttpEnv = (
  env: NodeJS.ProcessEnv
): ServerHttpOptions | undefined => {
  const http: ServerHttpOptions = {};
  for (const key of KEYS) {
    const { env: name } = BOUNDS[key];
    const raw = env[name];
    if (raw !== undefined) http[key] = assertSetting(key, parseEnvNumber(raw), name);
  }
  return Object.keys(http).length > 0 ? http : undefined;
};

/** Validate every configuration source before the settings reach the server. */
export const normalizeServerHttp = (
  http: ServerHttpOptions | undefined
): Readonly<ServerHttpOptions> | undefined => {
  if (http === undefined) return undefined;
  if (typeof http !== 'object' || http === null || Array.isArray(http)) {
    throw new Error('server.http must be an object');
  }
  for (const key of Object.keys(http)) {
    if (!(KEYS as string[]).includes(key)) {
      throw new Error(`server.http contains unsupported setting '${key}'`);
    }
  }
  const normalized: ServerHttpOptions = {};
  for (const key of KEYS) {
    const value = http[key];
    if (value !== undefined) normalized[key] = assertSetting(key, value, `server.http.${key}`);
  }
  return Object.freeze(normalized);
};
