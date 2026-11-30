import type { ServerShutdownOptions } from '@constructive-io/graphql-types';
import { SERVER_SHUTDOWN_CLEANUP_MS, serverShutdownDefaults } from '@constructive-io/graphql-types';
import { parseEnvNumber } from '12factor-env';

type ShutdownKey = keyof ServerShutdownOptions;

// setTimeout fires at once for longer delays, so a larger value would not wait.
const MAX_TIMER_MS = 2_147_483_647;

const ENV: Record<ShutdownKey, string> = {
  delayMs: 'GRAPHQL_SHUTDOWN_DELAY_MS',
  graceMs: 'GRAPHQL_SHUTDOWN_GRACE_MS'
};

const KEYS = Object.keys(ENV) as ShutdownKey[];

const assertTiming = (value: unknown, label: string): number => {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > MAX_TIMER_MS) {
    throw new Error(`${label} must be an integer from 0 to ${MAX_TIMER_MS}`);
  }
  return value as number;
};

/** Shutdown timings set through `GRAPHQL_SHUTDOWN_*`; absent when none is set. */
export const getServerShutdownEnv = (
  env: NodeJS.ProcessEnv
): ServerShutdownOptions | undefined => {
  const shutdown: ServerShutdownOptions = {};
  for (const key of KEYS) {
    const raw = env[ENV[key]];
    if (raw !== undefined) shutdown[key] = assertTiming(parseEnvNumber(raw), ENV[key]);
  }
  return Object.keys(shutdown).length > 0 ? shutdown : undefined;
};

/**
 * Validate every configuration source before the timings reach the server.
 * The whole shutdown, defaults included, must also fit one timer, because the
 * server stops waiting after delay + grace + cleanup.
 */
export const normalizeServerShutdown = (
  shutdown: ServerShutdownOptions | undefined
): Readonly<ServerShutdownOptions> | undefined => {
  if (shutdown === undefined) return undefined;
  if (typeof shutdown !== 'object' || shutdown === null || Array.isArray(shutdown)) {
    throw new Error('server.shutdown must be an object');
  }
  for (const key of Object.keys(shutdown)) {
    if (!(KEYS as string[]).includes(key)) {
      throw new Error(`server.shutdown contains unsupported setting '${key}'`);
    }
  }
  const normalized: ServerShutdownOptions = {};
  for (const key of KEYS) {
    const value = shutdown[key];
    if (value !== undefined) normalized[key] = assertTiming(value, `server.shutdown.${key}`);
  }
  const total =
    (normalized.delayMs ?? serverShutdownDefaults.delayMs) +
    (normalized.graceMs ?? serverShutdownDefaults.graceMs) +
    SERVER_SHUTDOWN_CLEANUP_MS;
  if (total > MAX_TIMER_MS) {
    throw new Error(
      `server.shutdown.delayMs + server.shutdown.graceMs + ${SERVER_SHUTDOWN_CLEANUP_MS} ms of cleanup ` +
        `must be at most ${MAX_TIMER_MS} ms`
    );
  }
  return Object.freeze(normalized);
};
