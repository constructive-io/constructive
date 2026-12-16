import { backendFetch, NoAnswerError, retryAfterSeconds, type TransportFailure,transportFailure } from '@agentic-kit/db-tools';
import { format, getDefinition } from '@constructive-io/errors';

/** The request got no whole answer: refused, reset, no such host, a TLS failure, an answer cut short, or the time limit. */
export class BackendUnreachableError extends Error {
  constructor(
    endpoint: string,
    readonly cause: unknown
  ) {
    super(unreachableText(endpoint, cause));
    this.name = 'BackendUnreachableError';
  }
}

const MAY_HAVE_APPLIED = 'The change it asked for may have been applied all the same: check before you retry.';

function unreachableText(endpoint: string, cause: unknown): string {
  const change = cause instanceof NoAnswerError && cause.change;
  switch (cause instanceof NoAnswerError ? cause.reason : 'unreachable') {
  case 'time-limit':
    return `The server at ${endpoint} did not answer: ${(cause as Error).message}. ${change ? MAY_HAVE_APPLIED : 'Check that it is running, then retry.'}`;
  case 'cut':
    return `The server at ${endpoint} closed the connection before its answer was complete. ${change ? MAY_HAVE_APPLIED : 'Retry; if it keeps happening, check the backend.'}`;
  case 'stopped':
    return `The request to the server at ${endpoint} was stopped.`;
  default:
    return `Could not reach the server at ${endpoint}. Check that it is running, or pick a different backend.`;
  }
}

/** The server answered that it limits requests (HTTP 429) or that it failed (5xx). Its body is not read. */
export class BackendStatusError extends Error {
  constructor(
    endpoint: string,
    readonly status: number,
    readonly retryAfterSeconds: number | undefined
  ) {
    super(`The server at ${endpoint} answered HTTP ${status}.`);
    this.name = 'BackendStatusError';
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
 * A fetch for one endpoint, through the transport every backend request shares (its time limit and the run's signal),
 * that tags a request with no whole answer, records the HTTP status of the last answer, throws on a limited or failed
 * answer, and refuses a redirect, so a password or a key never goes to a URL that was not checked.
 */
export function trackedFetch(endpoint: string): { fetch: typeof fetch; status(): number | undefined } {
  const base = backendFetch();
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
    if (response.status === 429 || response.status >= 500) {
      throw new BackendStatusError(endpoint, response.status, retryAfterSeconds(response.headers.get('retry-after')));
    }
    return response;
  };
  return { fetch: tracked as typeof fetch, status: () => status };
}

/**
 * A failed auth request read the way every backend request is (`transportFailure`): no whole answer, a limited
 * request, or a failing backend. Undefined when the backend answered and its own errors decide.
 */
export function transportOf(err: unknown): TransportFailure | undefined {
  if (err instanceof BackendUnreachableError) return transportFailure([{ message: err.message, extensions: { code: 'NETWORK' } }]);
  if (err instanceof BackendStatusError) {
    return transportFailure([{ message: err.message, extensions: { httpStatus: err.status, retryAfterSeconds: err.retryAfterSeconds } }]);
  }
  return undefined;
}

export function isNetworkError(err: unknown): boolean {
  return err instanceof BackendUnreachableError;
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

export function errorContext(err: unknown, code: string): Record<string, unknown> | undefined {
  return codedErrors(err).find((error) => error.code === code)?.context;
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
  if (err instanceof BackendStatusError) return transportOf(err)?.detail ?? err.message;
  const codes = errorCodes(err);
  return codes.length > 0 ? `the server answered ${codes.join(', ')}` : 'the server answered with no error code';
}

export type SignInErrorKind =
  | 'invalid-input'
  | 'invalid-credentials'
  | 'second-factor-required'
  | 'second-factor-unsupported'
  | 'refused'
  | 'rate-limited'
  | 'backend-unreachable'
  | 'server-error';

export type SignInFlow = 'password' | 'browser';

/** A failed sign-in, by what the caller can do about it. `code` is the server's error code, when it gave one. */
export class SignInError extends Error {
  readonly flow: SignInFlow;

  constructor(
    readonly kind: SignInErrorKind,
    message: string,
    readonly code?: string,
    options?: { flow?: SignInFlow }
  ) {
    super(message);
    this.name = 'SignInError';
    this.flow = options?.flow ?? 'password';
  }
}

/** The kind of a limited or failed answer, as the one transport reading names it. */
export const transportKind = (err: BackendStatusError): 'rate-limited' | 'server-error' =>
  transportOf(err)?.code === 'rate-limited' ? 'rate-limited' : 'server-error';

/** The kind of a sign-in the registry's HTTP status of a public code refuses. */
function signInKind(refusal: PublicRefusal): SignInErrorKind {
  if (isUnavailable(refusal)) return 'server-error';
  if (refusal.code === 'PRIMARY_AUTH_METHOD_MISMATCH') return 'refused';
  if (refusal.status === 401) return 'invalid-credentials';
  if (refusal.status === 400 || refusal.status === 413 || refusal.status === 415) return 'invalid-input';
  return 'refused';
}

/**
 * The sign-in request failed before the server said who the user is. Classified
 * by facts only: no answer, the HTTP status (`status`), then `extensions.code`
 * by the backend's error registry; never by message text. `what` names the request in the message: a sign-in, unless
 * the caller sent another request of the auth endpoint.
 */
export function signInFailure(err: unknown, endpoint: string, status: number | undefined, what = 'sign-in'): SignInError {
  if (isNetworkError(err)) return new SignInError('backend-unreachable', describeAuthError(err));
  if (err instanceof RedirectRefusedError) return new SignInError('server-error', err.message, `HTTP_${err.status}`);
  if (err instanceof BackendStatusError) return new SignInError(transportKind(err), `The ${what} at ${endpoint} failed: ${describeAuthError(err)}.`, `HTTP_${err.status}`);
  if (status !== undefined && (status < 200 || status >= 300)) {
    return new SignInError('server-error', `The server at ${endpoint} answered the ${what} with HTTP ${status}. Retry later, or check the backend logs.`, `HTTP_${status}`);
  }
  const refusal = publicRefusal(err);
  if (refusal) return new SignInError(signInKind(refusal), `The server at ${endpoint} refused the ${what}. ${refusal.words}`, refusal.code);
  const code = errorCodes(err)[0];
  return new SignInError('server-error', `The server at ${endpoint} failed to answer the ${what} (${describeAuthError(err)}). Retry later, or check the backend logs.`, code);
}
