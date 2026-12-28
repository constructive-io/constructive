import { createFetch } from '@constructive-io/fetch';
import type { compute } from '@constructive-io/sdk';

// A refusal can carry a bare `extensions.code` and no message, which the SDK's
// error type does not allow for. Non-2xx responses parsed by gqlExecutor also
// carry `httpStatus` and optional `retryAfterSeconds`.
export type GqlError = {
  message?: string;
  extensions?: {
    code?: string;
    class?: string;
    http?: number;
    httpStatus?: number;
    retryAfterSeconds?: number;
  } & Record<string, unknown>;
};

/** The request seam of every generated SDK client: tests and wrappers inject one. */
export type GqlExecutor = compute.GraphQLAdapter;

export type ComputeGqlErrorKind = 'auth' | 'offline' | 'server' | 'denied' | 'unknown';

export type ComputeGqlErrorMeta = {
  httpStatus?: number;
  retryAfterSeconds?: number;
};

export class ComputeGqlError extends Error {
  kind: ComputeGqlErrorKind;
  code?: string;
  httpStatus?: number;
  retryAfterSeconds?: number;
  constructor(kind: ComputeGqlErrorKind, message: string, code?: string, meta?: ComputeGqlErrorMeta) {
    super(message);
    this.name = 'ComputeGqlError';
    this.kind = kind;
    this.code = code;
    this.httpStatus = meta?.httpStatus;
    this.retryAfterSeconds = meta?.retryAfterSeconds;
  }
}

const AUTH_RE =
  /unauthenticated|unauthorized|permission denied for|jwt|http 401|http 403|invalid token/i;
const RLS_RE = /row-level security|violates row-level/i;
const OFFLINE_RE =
  /econnrefused|enotfound|eai_again|etimedout|econnreset|network|fetch failed|failed to fetch|load failed|socket hang up|abort/i;

// Node's fetch reports a refused connection as an AggregateError whose own message
// is empty and whose per-address causes carry the ECONNREFUSED text, so flattening
// is what keeps an unreachable backend reading as 'offline' instead of 'unknown'.
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const aggregated = (err as { errors?: unknown }).errors;
  const nested: unknown[] = Array.isArray(aggregated) ? [...aggregated] : [];
  if (err.cause) nested.push(err.cause);
  return [err.message, ...nested.map((e) => (e instanceof Error ? e.message : String(e)))]
    .filter(Boolean)
    .join('; ');
}

// The backend answers a rejected credential with `{ extensions: { code:
// 'UNAUTHENTICATED' } }` and no message at all, so the code is checked before the
// message text rather than as a fallback.
const CODE_KINDS: Record<string, ComputeGqlErrorKind> = {
  UNAUTHENTICATED: 'auth',
  NOT_AUTHENTICATED: 'auth',
  UNAUTHORIZED: 'auth',
  FORBIDDEN: 'auth',
  NOT_AUTHORIZED: 'denied',
  INSUFFICIENT_PRIVILEGE: 'denied',
  42501: 'denied',
  INTERNAL_SERVER_ERROR: 'server',
  SCHEMA_BUILD_UNAVAILABLE: 'server',
  SERVICE_UNAVAILABLE: 'server',
};

// Maps a transport or GraphQL error onto the recovery the caller owes the user:
// 'offline' retries later, 'auth'/'denied' needs a fresh credential or a backend
// grant, 'server' retries, 'unknown' is reported.
export function classifyGqlError(
  message: string,
  code?: string,
  httpStatus?: number,
): ComputeGqlErrorKind {
  if (RLS_RE.test(message)) return 'denied';
  if (code && Object.hasOwn(CODE_KINDS, code)) return CODE_KINDS[code];
  if (httpStatus === 401 || httpStatus === 403 || AUTH_RE.test(message)) return 'auth';
  if ((httpStatus !== undefined && httpStatus >= 500) || /^HTTP 5\d\d/i.test(message)) {
    return 'server';
  }
  if (OFFLINE_RE.test(message)) return 'offline';
  return 'unknown';
}

// What the backend answers when the row is missing, or hidden from this caller
// by RLS (another account's row): the same outcome for this client either way.
// The server answers NOT_FOUND; an older server passed the database's message
// through.
const NOTHING_DELETED_RE = /no values were deleted/i;

/** True when a delete matched no row this caller may delete, so a retry cannot change it. */
export function isNothingDeleted(err: unknown): boolean {
  return err instanceof ComputeGqlError && (err.code === 'NOT_FOUND' || NOTHING_DELETED_RE.test(err.message));
}

/** Seconds a `Retry-After` header asks to wait: integer seconds, or an HTTP date. */
export function parseRetryAfterSeconds(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds : undefined;
  }
  // V8's Date.parse accepts signed/fractional numbers like "-5" or "1.5" as dates.
  if (/^[+-]?\d/.test(trimmed)) return undefined;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseGqlError(value: unknown, meta: ComputeGqlErrorMeta): compute.GraphQLError[] {
  if (!isRecord(value)) return [];
  const extensions = isRecord(value.extensions) ? value.extensions : {};
  const { code, class: errorClass, ...details } = extensions;
  const message = typeof value.message === 'string' ? value.message : undefined;
  if (message === undefined && typeof code !== 'string') return [];
  return [{
    ...value,
    message: message ?? String(code),
    extensions: {
      ...details,
      ...(typeof code === 'string' ? { code } : {}),
      ...(typeof errorClass === 'string' ? { class: errorClass } : {}),
      ...meta,
    },
  }];
}

/**
 * GraphQL fetch executor that keeps non-2xx GraphQL JSON error bodies, HTTP
 * status codes, and `Retry-After` headers instead of dropping them like the
 * generated SDK `FetchAdapter`.
 */
export function gqlExecutor(
  endpoint: string,
  headers: Record<string, string> = {},
  fetchFn?: typeof globalThis.fetch,
): GqlExecutor {
  const send = (fetchFn ?? createFetch()).bind(globalThis);
  return {
    async execute<T>(
      document: string,
      variables?: Record<string, unknown>,
    ): Promise<compute.QueryResult<T>> {
      const response = await send(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
        body: JSON.stringify({ query: document, variables: variables ?? {} }),
      });
      const retryAfter = parseRetryAfterSeconds(response.headers?.get?.('Retry-After'));
      const meta = {
        ...(!response.ok && typeof response.status === 'number'
          ? { httpStatus: response.status }
          : {}),
        ...(retryAfter !== undefined ? { retryAfterSeconds: retryAfter } : {}),
      };
      const json: unknown = await response.json().catch((): null => null);
      if (isRecord(json)) {
        if (Object.hasOwn(json, 'errors')) {
          const errors = Array.isArray(json.errors)
            ? json.errors.flatMap((error: unknown) => parseGqlError(error, meta))
            : [];
          if (errors.length) return { ok: false, data: null, errors };
        } else if (response.ok && Object.hasOwn(json, 'data') &&
          (json.data === null || isRecord(json.data))) {
          return { ok: true, data: json.data as T, errors: undefined };
        }
      }
      const text = response.statusText ? `: ${response.statusText}` : '';
      const suffix = response.ok ? ' (invalid GraphQL response)' : '';
      return {
        ok: false,
        data: null,
        errors: [{ message: `HTTP ${response.status}${text}${suffix}`, extensions: meta }],
      };
    },
  };
}

export function fetchExecutor(
  endpoint: string,
  bearer: string,
  fetchFn?: typeof globalThis.fetch,
): GqlExecutor {
  return gqlExecutor(endpoint, { Authorization: `Bearer ${bearer}` }, fetchFn);
}

/** Runs a generated SDK call and throws a refusal as a classified ComputeGqlError. */
export async function runOrm<T>(call: { execute(): Promise<compute.QueryResult<T>> }): Promise<T> {
  let result: compute.QueryResult<T>;
  try {
    result = await call.execute();
  } catch (err) {
    const message = errorText(err);
    throw new ComputeGqlError(classifyGqlError(message), message);
  }
  if (result.ok) return result.data;
  const first: GqlError | undefined = result.errors?.[0];
  const ext = first?.extensions;
  const code = ext?.code;
  const httpStatus =
    typeof ext?.http === 'number'
      ? ext.http
      : typeof ext?.httpStatus === 'number' && ext.httpStatus >= 400
        ? ext.httpStatus
        : undefined;
  const retryAfterSeconds =
    typeof ext?.retryAfterSeconds === 'number' ? ext.retryAfterSeconds : undefined;
  const message = first?.message || code || 'unknown error';
  throw new ComputeGqlError(classifyGqlError(message, code, httpStatus), message, code, {
    httpStatus,
    retryAfterSeconds,
  });
}

/** For a document no generated SDK can build, such as one derived from a tenant's `_meta`. */
export function execGql<T>(
  executor: GqlExecutor,
  document: string,
  variables: Record<string, unknown>,
): Promise<T> {
  return runOrm({ execute: () => executor.execute<T>(document, variables) });
}

/**
 * The error a refused GraphQL answer throws as, for a caller that read the
 * answer itself. The first error's code rides along, so a caller can tell the
 * refusal apart.
 */
export function gqlRefusal(
  message: string,
  errors: ReadonlyArray<GqlError> | undefined,
): ComputeGqlError {
  const code = errors?.[0]?.extensions?.code;
  return new ComputeGqlError(classifyGqlError(message, code), message, code);
}

export const REQUEST_TIMEOUT_MS = 30_000;

// A request with no answer in time aborts, so a dead connection reads as
// offline and the caller can retry, instead of a wait that never ends. The
// base is the SDK's default fetch, which reaches `*.localhost` hosts.
export function timedFetch(base: typeof globalThis.fetch = createFetch()): typeof globalThis.fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return base(input, { ...init, signal });
  };
}
