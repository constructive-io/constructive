const TRANSIENT =
  /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EPIPE|EHOSTUNREACH|ENETUNREACH|ENETDOWN|UND_ERR_[A-Z_]+)\b|fetch failed|network error|connection error|unable to connect|stream disconnected|error sending request|(?:connection|transport) (?:terminated|refused|reset|(?:is )?closed)|socket hang ?up|timed? ?out|overloaded|rate.?limit|service unavailable|bad gateway|gateway time-?out|\b(HTTP|status|API Error:?)\s*(408|429|502|503|504|529)\b/i;

const FATAL =
  /\b(UNAUTHENTICATED|UNAUTHORIZED|FORBIDDEN|INVALID_TOKEN|EXPIRED_TOKEN|TOKEN_EXPIRED|JWT_EXPIRED)\b|invalid (api.?key|token|x-api-key)|authentication (failed|error)|permission denied|\bvalidation\b|\b(HTTP|status|API Error:?)\s*4(?!08|29)\d\d\b/i;

export function isTransientTurnFailure(err: unknown): boolean {
  const parts: string[] = [];
  let current = err;
  for (let depth = 0; current && depth < 4; depth++) {
    if (typeof current !== 'object') {
      parts.push(String(current));
      break;
    }
    const { message, code, cause } = current as { message?: unknown; code?: unknown; cause?: unknown };
    if (typeof message === 'string') parts.push(message);
    if (typeof code === 'string') parts.push(code);
    current = cause;
  }
  const detail = parts.join(': ');
  return !FATAL.test(detail) && TRANSIENT.test(detail);
}

export function waitForTurnRetry(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}

export function continuePrompt(prompt: string): string {
  return `The connection dropped while you were working. Continue from where you left off. Check what is already done first and do not repeat it.\n\nThe request was:\n${prompt}`;
}
