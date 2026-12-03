export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_MAX_TOKEN_LENGTH = 2048;
export const TURNSTILE_DEFAULT_TIMEOUT_MS = 5000;

export const TURNSTILE_TEST_SITE_KEYS: ReadonlySet<string> = new Set([
  '1x00000000000000000000AA',
  '2x00000000000000000000AB',
  '3x00000000000000000000FF'
]);

export const TURNSTILE_ERROR_CODES: ReadonlySet<string> = new Set([
  'missing-input-secret',
  'invalid-input-secret',
  'missing-input-response',
  'invalid-input-response',
  'bad-request',
  'timeout-or-duplicate',
  'internal-error'
]);

export type TurnstileRefusal =
  | 'token_missing'
  | 'missing-secret'
  | 'unreachable'
  | 'malformed'
  | 'rejected'
  | 'hostname'
  | 'hostname-list';

/** The `detail` of a refusal goes into server logs, so it must never hold the secret or the token. */
export type TurnstileVerdict =
  | { outcome: 'accepted' }
  | { outcome: 'refused'; reason: TurnstileRefusal; detail?: string };

export interface VerifyTurnstileOptions {
  secretKey?: string;
  expectedHostname?: string;
  expectedHostnames?: string[];
  siteKey?: string;
  remoteip?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isHostname = (entry: unknown): entry is string => {
  if (typeof entry !== 'string') return false;
  const trimmed = entry.trim();
  return trimmed.length > 0 && trimmed.length <= 253 && HOSTNAME_PATTERN.test(trimmed);
};

const parseExpectedHostnames = (expected: unknown): string[] | null => {
  if (expected == null) return [];
  if (!Array.isArray(expected)) return null;
  if (expected.length === 0) return [];
  const normalized: string[] = [];
  for (const entry of expected) {
    if (!isHostname(entry)) return null;
    normalized.push(entry.trim().toLowerCase());
  }
  return normalized;
};

/**
 * The server log carries whatever goes into `detail`. A code outside the set
 * Cloudflare documents becomes `unknown`, so a crafted or new code cannot put
 * arbitrary text into a server log.
 */
const describeErrorCodes = (codes: unknown): string =>
  Array.isArray(codes) && codes.length > 0
    ? codes.map((code) => (typeof code === 'string' && TURNSTILE_ERROR_CODES.has(code) ? code : 'unknown')).join(', ')
    : 'unknown';

const hostnameRefusal = (
  hostname: string,
  expectedHostname: string | undefined,
  expectedHostnames: string[],
  siteKey: string | undefined
): TurnstileVerdict | undefined => {
  const trimmedSiteKey = typeof siteKey === 'string' ? siteKey.trim() : '';
  if (trimmedSiteKey && TURNSTILE_TEST_SITE_KEYS.has(trimmedSiteKey)) {
    return undefined;
  }

  const normalizedExpectedHost =
    typeof expectedHostname === 'string' ? expectedHostname.trim().toLowerCase() : '';
  if (normalizedExpectedHost.length === 0 && expectedHostnames.length === 0) {
    return undefined;
  }

  const host = hostname.toLowerCase();
  if (host.length > 0) {
    if (normalizedExpectedHost && host === normalizedExpectedHost) return undefined;
    if (expectedHostnames.some((name) => host === name || host.endsWith(`.${name}`))) return undefined;
  }

  return { outcome: 'refused', reason: 'hostname', ...(hostname && { detail: hostname }) };
};

const readSiteverifyAnswer = (
  body: unknown,
  expectedHostname: string | undefined,
  expectedHostnames: string[],
  siteKey: string | undefined
): TurnstileVerdict => {
  if (!isRecord(body) || typeof body.success !== 'boolean') {
    return { outcome: 'refused', reason: 'malformed' };
  }
  if (!body.success) {
    return {
      outcome: 'refused',
      reason: 'rejected',
      detail: describeErrorCodes(body['error-codes'])
    };
  }
  const hostname = typeof body.hostname === 'string' ? body.hostname : '';
  return hostnameRefusal(hostname, expectedHostname, expectedHostnames, siteKey) ?? { outcome: 'accepted' };
};

export const verifyTurnstileToken = async (
  token: string,
  options?: VerifyTurnstileOptions
): Promise<TurnstileVerdict> => {
  if (typeof token !== 'string' || token.length > TURNSTILE_MAX_TOKEN_LENGTH || token.trim().length === 0) {
    return { outcome: 'refused', reason: 'token_missing' };
  }

  const secretKey = typeof options?.secretKey === 'string' ? options.secretKey.trim() : '';
  if (!secretKey) {
    return { outcome: 'refused', reason: 'missing-secret' };
  }

  const expectedHostnames = parseExpectedHostnames(options?.expectedHostnames);
  if (expectedHostnames === null) {
    return { outcome: 'refused', reason: 'hostname-list' };
  }

  if (options?.signal?.aborted) {
    return { outcome: 'refused', reason: 'unreachable' };
  }

  const params = new URLSearchParams({ secret: secretKey, response: token.trim() });
  const remoteip = typeof options?.remoteip === 'string' ? options.remoteip.trim() : '';
  if (remoteip) params.set('remoteip', remoteip);

  const timeoutMs = options?.timeoutMs ?? TURNSTILE_DEFAULT_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options?.signal ? AbortSignal.any([timeoutSignal, options.signal]) : timeoutSignal;

  let res: Response;
  try {
    res = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      body: params,
      redirect: 'manual',
      signal
    });
  } catch {
    return { outcome: 'refused', reason: 'unreachable' };
  }

  if (!res.ok) {
    await res.body?.cancel().catch((): void => undefined);
    return { outcome: 'refused', reason: 'unreachable', detail: `HTTP ${res.status}` };
  }

  try {
    const body: unknown = await res.json();
    return readSiteverifyAnswer(body, options?.expectedHostname, expectedHostnames, options?.siteKey);
  } catch {
    // The timeout and caller signal cover reading the response body too.
    return { outcome: 'refused', reason: signal.aborted ? 'unreachable' : 'malformed' };
  }
};
