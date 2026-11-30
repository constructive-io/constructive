import type { CaptchaOptions } from '@constructive-io/graphql-types';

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
export type CaptchaRefusal = 'missing-secret' | 'unreachable' | 'malformed' | 'rejected' | 'hostname';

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

/**
 * Whether a hostname the verifier reports is one of the expected ones. A
 * hostname passes when it equals an expected entry or ends with a dot
 * followed by one, so an entry covers its subdomains as it does in
 * Cloudflare. `launchql.dev` admits `auth.launchql.dev` and refuses
 * `evillaunchql.dev`. An empty entry admits nothing.
 */
const hostnameAllowed = (hostname: string, expected: readonly string[]): boolean => {
  const host = hostname.toLowerCase();
  return expected.some((entry) => {
    const name = entry.trim().toLowerCase();
    return name !== '' && (host === name || host.endsWith(`.${name}`));
  });
};

/** Reads one siteverify answer. Anything but `success: true` from an expected hostname refuses the token. */
const readSiteverifyAnswer = (body: unknown, expectedHostnames?: readonly string[]): CaptchaVerdict => {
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
  // Turnstile reports the full host the challenge ran on. With a list
  // configured, an answer that names no host cannot be trusted either.
  const hostname = typeof body.hostname === 'string' ? body.hostname : '';
  if (expectedHostnames?.length && !hostnameAllowed(hostname, expectedHostnames)) {
    return { outcome: 'refused', reason: 'hostname', ...(hostname && { detail: hostname }) };
  }
  return { outcome: 'accepted' };
};

/**
 * Checks a token with Cloudflare Turnstile, the only provider, and fails
 * closed. A missing secret, a service that cannot be reached or does not
 * answer in time, an answer the server cannot read, an answer that does not
 * say `success: true`, and a success from a hostname outside
 * `expectedHostnames` each refuse the token. While `expectedHostnames` is
 * empty, any hostname passes.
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
  return readSiteverifyAnswer(body, settings?.expectedHostnames);
};
