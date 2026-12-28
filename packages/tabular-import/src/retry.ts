import type { ClassifiedError } from './writer';

export type Attempt<T> = { ok: true; value: T } | { ok: false; error: ClassifiedError; cause: unknown };

export type RetryPolicy = {
  maxRateLimitRetries: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  classifyError: (error: unknown) => ClassifiedError;
  onRateLimitWait?: (ms: number) => void;
  halted: () => boolean | undefined;
  signal?: AbortSignal;
};

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    }
    if (signal?.aborted) finish();
    else signal?.addEventListener('abort', finish, { once: true });
  });
}

/** Send, retrying rate limits with backoff. Every other error is returned classified. */
export async function sendWithRetry<T>(send: () => Promise<T>, policy: RetryPolicy): Promise<Attempt<T>> {
  const { maxRateLimitRetries, baseBackoffMs, maxBackoffMs, sleep, classifyError, onRateLimitWait, halted, signal } = policy;
  for (let retry = 0; !halted(); retry += 1) {
    try {
      return { ok: true, value: await send() };
    } catch (cause) {
      const error = classifyError(cause);
      if (error.kind !== 'rate_limit' || retry >= maxRateLimitRetries) return { ok: false, error, cause };
      if (halted()) break;
      const backoff = Math.min(maxBackoffMs, baseBackoffMs * 2 ** retry);
      const wait = Math.max(0, backoff, error.retryAfterMs ?? 0);
      onRateLimitWait?.(wait);
      try {
        if (!halted()) await sleep(wait, signal);
      } catch (cause) {
        if (!halted()) throw cause;
      }
    }
  }
  return { ok: false, error: { kind: 'not_sent', message: '' }, cause: null };
}
