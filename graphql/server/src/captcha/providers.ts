import type { CaptchaOptions } from '@constructive-io/graphql-types';

const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const SITEVERIFY_TIMEOUT_MS = 5000;

/**
 * Why the server refused a token. The client gets one code for all of them,
 * `CAPTCHA_FAILED`. The reason tells the server log which one it was.
 */
export type CaptchaRefusal =
  | 'missing-secret'
  | 'unreachable'
  | 'malformed'
  | 'rejected'
  | 'hostname'
  | 'hostname-list';

/** The `detail` of a refusal goes into the server log, so it must never hold the secret or the token. */
export type CaptchaVerdict =
  | { outcome: 'accepted' }
  | { outcome: 'refused'; reason: CaptchaRefusal; detail?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

const isHostname = (entry: unknown): entry is string => {
  if (typeof entry !== 'string') return false;
  const trimmed = entry.trim();
  return trimmed.length > 0 && trimmed.length <= 253 && HOSTNAME_PATTERN.test(trimmed);
};

/**
 * An entry covers itself and its subdomains, because that is the rule
 * Cloudflare applies to a widget's hostnames. No list means any host. A list
 * the server cannot read refuses every host, so it is never honoured in part.
 */
const hostnameRefusal = (hostname: string, expected: unknown): CaptchaVerdict | undefined => {
  if (expected == null || (Array.isArray(expected) && expected.length === 0)) return undefined;
  if (!Array.isArray(expected) || !expected.every(isHostname)) {
    return { outcome: 'refused', reason: 'hostname-list' };
  }
  const host = hostname.toLowerCase();
  const names = expected.map((entry) => entry.trim().toLowerCase());
  if (names.some((name) => host === name || host.endsWith(`.${name}`))) return undefined;
  return { outcome: 'refused', reason: 'hostname', ...(hostname && { detail: hostname }) };
};

const readSiteverifyAnswer = (body: unknown, settings?: CaptchaOptions): CaptchaVerdict => {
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
  const hostname = typeof body.hostname === 'string' ? body.hostname : '';
  return hostnameRefusal(hostname, settings?.expectedHostnames) ?? { outcome: 'accepted' };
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
      redirect: 'manual',
      signal
    });
  } catch {
    return { outcome: 'refused', reason: 'unreachable' };
  }
  if (!res.ok) return { outcome: 'refused', reason: 'unreachable', detail: `HTTP ${res.status}` };

  try {
    const body: unknown = await res.json();
    return readSiteverifyAnswer(body, settings);
  } catch {
    // The timeout also covers reading the answer.
    return { outcome: 'refused', reason: signal.aborted ? 'unreachable' : 'malformed' };
  }
};
