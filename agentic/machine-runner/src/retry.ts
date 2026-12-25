export const RECONNECT_INITIAL_MS = 1_000;
export const RECONNECT_MAX_MS = 60_000;

/**
 * Capped exponential backoff. Half of each step is random, so machines that lost
 * the network together do not all dial back in the same instant.
 */
export function backoffDelay(
  attempt: number,
  initialMs = RECONNECT_INITIAL_MS,
  maxMs = RECONNECT_MAX_MS,
  random: () => number = Math.random
): number {
  const step = Math.min(maxMs, initialMs * 2 ** attempt);
  return Math.round(step / 2 + (step / 2) * random());
}

export type ErrorClass = 'transient' | 'fatal';

/** SQLSTATEs: bad authorization and bad password. */
const FATAL_CODES = new Set(['28000', '28P01']);
const FATAL_STATUSES = new Set([400, 401, 403, 422]);

/**
 * Whether retrying can help. Only a rejected credential or a rejected request
 * is fatal; anything unrecognised (ENOTFOUND, EAI_AGAIN, ECONNREFUSED,
 * ECONNRESET, ETIMEDOUT, 502/503/504, 57P01, 08006, 08001, ...) is retried.
 */
export function classifyError(error: { code?: unknown; status?: number }): ErrorClass {
  if (typeof error.status === 'number' && FATAL_STATUSES.has(error.status)) return 'fatal';
  if (typeof error.code === 'string' && FATAL_CODES.has(error.code)) return 'fatal';
  return 'transient';
}
