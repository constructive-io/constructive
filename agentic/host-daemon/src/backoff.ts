export const RETRY_INITIAL_MS = 1_000;
export const RETRY_MAX_MS = 60_000;
/** For a host that was turned away: it keeps asking, but rarely. */
export const SLOW_RETRY_MS = 5 * 60_000;

/**
 * Capped exponential backoff. Half of each step is random, so hosts cut off
 * together do not all come back in the same instant.
 */
export function backoffDelay(
  attempt: number,
  initialMs = RETRY_INITIAL_MS,
  maxMs = RETRY_MAX_MS,
): number {
  const step = Math.min(maxMs, initialMs * 2 ** attempt);
  return Math.round(step / 2 + (step / 2) * Math.random());
}
