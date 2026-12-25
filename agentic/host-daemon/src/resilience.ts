// Tells failures that pass on their own from failures that need a person.

export type FailureClass = 'transient' | 'fatal' | 'unknown';

const TRANSIENT_RE =
  /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EPIPE|EHOSTUNREACH|ENETUNREACH|ENETDOWN|UND_ERR_[A-Z_]+|57P01|57P03|08006|08001)\b|fetch failed|network error|connection error|unable to connect|stream disconnected|error sending request|connection (terminated|refused|reset|closed)|socket hang ?up|timed? ?out|overloaded|rate.?limit|terminating connection|service unavailable|bad gateway|gateway time-?out|\b(HTTP|status|API Error:?)\s*(408|429|502|503|504|529)\b/i;

const FATAL_RE =
  /\b(UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|INVALID_TOKEN|EXPIRED_TOKEN|TOKEN_EXPIRED|JWT_EXPIRED|42501|28P01|28000)\b|invalid (api.?key|token|x-api-key)|authentication (failed|error)|permission denied|\bvalidation\b|\b(HTTP|status|API Error:?)\s*4(?!08|29)\d\d\b/i;

export function errorMessageOf(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; current && depth < 4; depth++) {
    if (typeof current !== 'object') {
      parts.push(String(current));
      break;
    }
    const { message, code, cause } = current as {
      message?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    if (typeof code === 'string' && !String(message).includes(code)) parts.push(code);
    if (typeof message === 'string') parts.push(message);
    current = cause;
  }
  return parts.join(': ') || String(err);
}

export function classifyFailure(err: unknown): FailureClass {
  const text = errorMessageOf(err);
  if (FATAL_RE.test(text)) return 'fatal';
  return TRANSIENT_RE.test(text) ? 'transient' : 'unknown';
}

/** Resolves after `ms`, or as soon as `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}
