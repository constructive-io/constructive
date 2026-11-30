import type { CaptchaOptions } from '@constructive-io/graphql-env';

const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Cloudflare answers siteverify in a few hundred milliseconds. Past this the
 * token is refused rather than left waiting on a connection that may never
 * answer.
 */
const SITEVERIFY_TIMEOUT_MS = 5000;

/**
 * Why the server refused a token. The client gets one code for all of them,
 * `CAPTCHA_FAILED`. The reason tells the server log which one it was.
 */
export type CaptchaRefusal = 'missing-secret' | 'unreachable' | 'malformed' | 'rejected';

/**
 * The result of checking one token: accepted, or refused with the reason and
 * what the server may log about it. The detail never holds the secret or the
 * token.
 */
export type CaptchaVerdict =
  | { outcome: 'accepted' }
  | { outcome: 'refused'; reason: CaptchaRefusal; detail?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Reads one siteverify answer. Anything but an object that says `success: true` refuses the token. */
const readSiteverifyAnswer = (body: unknown): CaptchaVerdict => {
  if (!isRecord(body) || typeof body.success !== 'boolean') {
    return { outcome: 'refused', reason: 'malformed' };
  }
  if (!body.success) {
    const codes = body['error-codes'];
    return {
      outcome: 'refused',
      reason: 'rejected',
      ...(Array.isArray(codes) && { detail: codes.filter((code) => typeof code === 'string').join(', ') })
    };
  }
  return { outcome: 'accepted' };
};

/**
 * Checks a token with Cloudflare Turnstile, the only provider, and fails
 * closed. A missing secret, a service that cannot be reached or does not
 * answer in time, an answer the server cannot read, and an answer that does
 * not say `success: true` each refuse the token.
 */
export const verifyCaptchaToken = async (token: string, settings?: CaptchaOptions): Promise<CaptchaVerdict> => {
  const secretKey = settings?.secretKey;
  if (!secretKey) return { outcome: 'refused', reason: 'missing-secret' };

  const signal = AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({ secret: secretKey, response: token }),
      signal
    });
  } catch {
    return { outcome: 'refused', reason: 'unreachable' };
  }
  if (!res.ok) return { outcome: 'refused', reason: 'unreachable', detail: `HTTP ${res.status}` };

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    // The timeout also covers reading the answer.
    return { outcome: 'refused', reason: signal.aborted ? 'unreachable' : 'malformed' };
  }
  return readSiteverifyAnswer(body);
};
