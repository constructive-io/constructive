import type { CaptchaOptions } from '@constructive-io/graphql-types';

const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const SITEVERIFY_TIMEOUT_MS = 5000;

/**
 * Why the server refused a token. The client gets one code for all of them,
 * `CAPTCHA_FAILED`. The reason tells the server log which one it was.
 */
export type CaptchaRefusal = 'missing-secret' | 'unreachable' | 'malformed' | 'rejected' | 'hostname';

/** The `detail` of a refusal goes into the server log, so it must never hold the secret or the token. */
export type CaptchaVerdict =
  | { outcome: 'accepted' }
  | { outcome: 'refused'; reason: CaptchaRefusal; detail?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** An entry covers itself and its subdomains, the rule Cloudflare applies to a widget's hostnames. */
const hostnameAllowed = (hostname: string, expected: readonly string[]): boolean => {
  const host = hostname.toLowerCase();
  return expected.some((entry) => {
    const name = entry.trim().toLowerCase();
    return name !== '' && (host === name || host.endsWith(`.${name}`));
  });
};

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

/** Fails closed: every failure, a throw included, comes back as a refused verdict. */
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
