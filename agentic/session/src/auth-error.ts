import { format, getDefinition } from '@constructive-io/errors';
import { createFetch } from '@constructive-io/fetch';

/** The request never got an HTTP answer: refused, reset, no such host, a TLS failure. */
export class BackendUnreachableError extends Error {
  constructor(
    endpoint: string,
    readonly cause: unknown
  ) {
    super(`Could not reach the server at ${endpoint}. Check that it is running, or pick a different backend.`);
    this.name = 'BackendUnreachableError';
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** The server answered with a redirect, which a request that carries a password or a key never follows. */
export class RedirectRefusedError extends Error {
  constructor(
    endpoint: string,
    readonly status: number,
    location: string | null
  ) {
    const target = location === null ? undefined : shownLocation(location, endpoint);
    super(
      `The server at ${endpoint} answered with a redirect (HTTP ${status})${target ? ` to ${target}` : ''}. A request that carries a password or a key never follows a redirect, so nothing was sent there. If that is the right server, use its URL as the endpoint.`
    );
    this.name = 'RedirectRefusedError';
  }
}

function shownLocation(location: string, endpoint: string): string | undefined {
  try {
    const url = new URL(location, endpoint);
    url.username = '';
    url.password = '';
    return url.toString();
  } catch {
    return undefined;
  }
}

/**
 * A fetch for one endpoint that tags a request with no answer, records the HTTP status of the last answer, and
 * refuses a redirect, so a password or a key never goes to a URL that was not checked.
 */
export function trackedFetch(endpoint: string): { fetch: typeof fetch; status(): number | undefined } {
  const base = createFetch();
  let status: number | undefined;
  const tracked = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    let response: Response;
    try {
      response = await base(input, { ...init, redirect: 'manual' });
    } catch (err) {
      throw new BackendUnreachableError(endpoint, err);
    }
    status = response.status;
    if (REDIRECT_STATUSES.has(response.status)) throw new RedirectRefusedError(endpoint, response.status, response.headers.get('location'));
    return response;
  };
  return { fetch: tracked as typeof fetch, status: () => status };
}

export function isNetworkError(err: unknown): boolean {
  return err instanceof BackendUnreachableError || err instanceof AuthTimeoutError;
}

type CodedError = { code: string; context: Record<string, string | number | boolean | null> };

/**
 * The `extensions.code` and `extensions.context` of every GraphQL error in a failed call, wherever the client nested
 * it. Message text is never read: the server may put backend internals in it.
 */
function codedErrors(err: unknown): CodedError[] {
  const found: CodedError[] = [];
  const visited = new Set<object>();
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || visited.has(value)) return;
    visited.add(value);
    const record = value as Record<string, unknown>;
    const extensions = record.extensions as { code?: unknown; context?: unknown } | undefined;
    if (typeof extensions?.code === 'string') {
      const context = extensions.context && typeof extensions.context === 'object' ? (extensions.context as CodedError['context']) : {};
      found.push({ code: extensions.code, context });
    }
    if (Array.isArray(record.errors)) record.errors.forEach(visit);
    for (const key of ['cause', 'response', 'result', 'payload', 'data']) visit(record[key]);
  };
  visit(err);
  return found;
}

export function errorCodes(err: unknown): string[] {
  return [...new Set(codedErrors(err).map(({ code }) => code))];
}

/** What the backend refused with, by its error registry: the HTTP status the code stands for, and its public words. */
export interface PublicRefusal {
  code: string;
  status: number;
  words: string;
}

/**
 * The first code of a failed call that the backend's error registry (`@constructive-io/errors`) marks public, with
 * its words: they ship in that package, written for the person who sees them, so a CLI may show them. An internal or
 * unregistered code is no refusal: the backend failed, and only its logs say why.
 */
export function publicRefusal(err: unknown): PublicRefusal | undefined {
  for (const { code, context } of codedErrors(err)) {
    const definition = getDefinition(code);
    if (definition?.class === 'public') return { code, status: definition.http, words: format(code, context) };
  }
  return undefined;
}

/** A public refusal that says the backend could not answer now (a timeout, a service that is down). */
export const isUnavailable = ({ status }: PublicRefusal): boolean => status === 0 || status === 408 || status >= 500;

/** A failed auth call in our own words: why no answer came, else the server's codes, never its message text. */
export function describeAuthError(err: unknown): string {
  if (isNetworkError(err) || err instanceof RedirectRefusedError) return (err as Error).message;
  const codes = errorCodes(err);
  return codes.length > 0 ? `the server answered ${codes.join(', ')}` : 'the server answered with no error code';
}

export const AUTH_TIMEOUT_MS = 10_000;

export class AuthTimeoutError extends Error {
  constructor(endpoint: string, ms: number) {
    super(`The server at ${endpoint} did not respond within ${Math.round(ms / 1000)}s. Check the backend settings and try again.`);
    this.name = 'AuthTimeoutError';
  }
}

export function withAuthTimeout<T>(
  promise: Promise<T>,
  endpoint: string,
  ms: number = AUTH_TIMEOUT_MS
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new AuthTimeoutError(endpoint, ms));
    }, ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export type SignInErrorKind =
  | 'invalid-input'
  | 'invalid-credentials'
  | 'second-factor-required'
  | 'second-factor-unsupported'
  | 'refused'
  | 'backend-unreachable'
  | 'server-error';

/** A failed sign-in, by what the caller can do about it. `code` is the server's error code, when it gave one. */
export class SignInError extends Error {
  constructor(
    readonly kind: SignInErrorKind,
    message: string,
    readonly code?: string
  ) {
    super(message);
    this.name = 'SignInError';
  }
}

/** The kind of a sign-in the registry's HTTP status of a public code refuses. */
function signInKind(refusal: PublicRefusal): SignInErrorKind {
  if (isUnavailable(refusal)) return 'server-error';
  if (refusal.status === 401) return 'invalid-credentials';
  if (refusal.status === 400 || refusal.status === 413 || refusal.status === 415) return 'invalid-input';
  return 'refused';
}

/**
 * The sign-in request failed before the server said who the user is. Classified
 * by facts only: no answer, the HTTP status (`status`), then `extensions.code`
 * by the backend's error registry; never by message text.
 */
export function signInFailure(err: unknown, endpoint: string, status: number | undefined): SignInError {
  if (isNetworkError(err)) return new SignInError('backend-unreachable', describeAuthError(err));
  if (err instanceof RedirectRefusedError) return new SignInError('server-error', err.message, `HTTP_${err.status}`);
  if (status === 429) return new SignInError('refused', `The server at ${endpoint} refused the sign-in: too many requests (HTTP 429). Wait, then retry.`, 'HTTP_429');
  if (status !== undefined && (status < 200 || status >= 300)) {
    return new SignInError('server-error', `The server at ${endpoint} answered the sign-in with HTTP ${status}. Retry later, or check the backend logs.`, `HTTP_${status}`);
  }
  const refusal = publicRefusal(err);
  if (refusal) return new SignInError(signInKind(refusal), `The server at ${endpoint} refused the sign-in. ${refusal.words}`, refusal.code);
  const code = errorCodes(err)[0];
  return new SignInError('server-error', `The server at ${endpoint} failed to answer the sign-in (${describeAuthError(err)}). Retry later, or check the backend logs.`, code);
}
