// A GraphQL POST that keeps what the SDK's FetchAdapter throws away. That
// adapter turns any non-2xx into `HTTP 403: Forbidden` and drops the body, so
// a tenant API's `ACCESS_SUSPENDED` (a 403 with a JSON body, sent for a
// deleted or suspended database) reads the same as any other refusal. Here
// the body's errors keep their `extensions.code`, and every error carries the
// HTTP status it arrived with.

import { AsyncLocalStorage } from 'node:async_hooks';

import { listed } from '@agentic-kit/harness';
import { type ErrorContext, format, getDefinition } from '@constructive-io/errors';
import {
  createFetch,
  type GraphQLAdapter,
  type GraphQLError,
  type QueryResult,
} from '@constructive-io/graphql-query/runtime';
import { type FieldNode, Kind, type OperationDefinitionNode, parse } from 'graphql';

export type { GraphQLError };

/**
 * How long one backend request may take, from sending it to the last byte of its answer. It sits above the server's
 * default statement timeout (30 s), so a slow statement's own error comes first, and a write is not cut while it runs.
 */
export const backendRequest = { timeLimitMs: 40_000 };

const runSignal = new AsyncLocalStorage<AbortSignal>();

/** Runs `work` so that every backend request it starts ends, and closes its connection, when `signal` aborts. */
export function withRequestSignal<T>(signal: AbortSignal, work: () => T): T {
  return runSignal.run(signal, work);
}

/** True when either the run's signal (`withRequestSignal`) or `signal` has aborted. */
export function isRunStopped(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted || runSignal.getStore()?.aborted);
}

/** Waits `ms`, or less when the run's signal (`withRequestSignal`) or `signal` aborts; true when stopped. */
export function pauseInRun(ms: number, signal?: AbortSignal): Promise<boolean> {
  const run = runSignal.getStore();
  const active = run && signal ? AbortSignal.any([run, signal]) : run ?? signal;
  if (active?.aborted) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      active?.removeEventListener('abort', done);
      resolve(active?.aborted === true);
    };
    const timer = setTimeout(done, ms);
    active?.addEventListener('abort', done, { once: true });
  });
}

/** Why a backend request got no whole answer; the message says it in words that fit "the backend did not answer (…)". */
export class NoAnswerError extends Error {
  constructor(
    readonly reason: 'unreachable' | 'cut' | 'time-limit' | 'stopped',
    message: string,
    /** False only when the connection never opened, so the backend never saw the request. */
    readonly mayHaveArrived: boolean,
    /** The request was a GraphQL mutation: when it may have arrived, its change may have been applied. */
    readonly change: boolean,
  ) {
    super(message);
    this.name = 'NoAnswerError';
  }
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// Response refuses a body for these statuses.
const NULL_BODY = new Set([101, 103, 204, 205, 304]);

// The connection never opened, so the request never left.
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH']);

function noAnswer(err: unknown, request: RequestInit | undefined, limit: number, signal: AbortSignal, deadline: AbortSignal, answered: boolean): NoAnswerError {
  const change = isChange(request?.body);
  if (deadline.aborted) return new NoAnswerError('time-limit', `nothing came within ${limit / 1000} s`, true, change);
  if (signal.aborted) return new NoAnswerError('stopped', 'the request was stopped', true, change);
  if (answered) return new NoAnswerError('cut', 'the connection closed before the whole answer arrived', true, change);
  const cause = (err as { cause?: { code?: unknown }; code?: unknown } | null)?.cause?.code ?? (err as { code?: unknown } | null)?.code;
  const code = typeof cause === 'string' ? cause : undefined;
  return new NoAnswerError('unreachable', code ? `${errorText(err)} (${code})` : errorText(err), !NEVER_SENT.has(code ?? ''), change);
}

/** The operation a document runs: the one `operationName` names, or its only one. Undefined when it holds none of those. */
function operationOf(query: string, operationName: unknown): OperationDefinitionNode | undefined {
  const operations = parse(query).definitions.filter((definition): definition is OperationDefinitionNode => definition.kind === Kind.OPERATION_DEFINITION);
  return operationName === undefined || operationName === null
    ? operations.length === 1 ? operations[0] : undefined
    : operations.find((one) => one.name?.value === operationName);
}

// Whether a request body runs a GraphQL mutation, for the words of its failure.
function isChange(body: unknown): boolean {
  if (typeof body !== 'string') return false;
  try {
    const { query, operationName } = JSON.parse(body) as { query?: unknown; operationName?: unknown };
    return typeof query === 'string' && operationOf(query, operationName)?.operation === 'mutation';
  } catch {
    return false;
  }
}

/** A request with no whole answer, as the error postGraphQL gives for it. */
export function unansweredError(err: unknown): GraphQLError {
  const applied = err instanceof NoAnswerError && err.change && err.mayHaveArrived;
  return { message: errorText(err), extensions: { code: 'NETWORK', ...(applied ? { mayHaveApplied: true } : {}) } };
}

/**
 * The fetch every backend request goes through. A request ends at the time limit, at the caller's signal and at the
 * run's (`withRequestSignal`), and the whole answer is read within that, so an answer cut short is an error, never a
 * shorter answer. The limit's timer holds the process open, and the request settles even when `base` ignores the
 * abort: a request that never ends can no longer end a run silently. A failure throws a `NoAnswerError`.
 */
export function backendFetch(base: typeof fetch = createFetch(), timeLimitMs?: number): typeof fetch {
  const send = base.bind(globalThis) as typeof fetch;
  return async (input, init) => {
    const limit = timeLimitMs === undefined
      ? backendRequest.timeLimitMs
      : Math.min(backendRequest.timeLimitMs, Math.max(1, timeLimitMs));
    const deadline = new AbortController();
    const signal = AbortSignal.any([deadline.signal, init?.signal, runSignal.getStore()].filter((one): one is AbortSignal => Boolean(one)));
    // A fetch that adds its abort listener late sends a request whose signal has already aborted, so it never gets one.
    if (signal.aborted) throw new NoAnswerError('stopped', 'the request was stopped before it was sent', false, isChange(init?.body));
    const timer = setTimeout(() => deadline.abort(), limit);
    let answered = false;
    const exchange = (async () => {
      const response = await send(input, { ...init, signal });
      answered = true;
      const body = await response.arrayBuffer();
      return new Response(NULL_BODY.has(response.status) ? null : body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    })();
    let stop = (): void => undefined;
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = () => reject(signal.reason);
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    });
    try {
      return await Promise.race([exchange, stopped]);
    } catch (err) {
      throw noAnswer(err, init, limit, signal, deadline.signal, answered);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      // The race may leave the exchange to fail later, with no one to read it.
      exchange.catch((): void => undefined);
      stopped.catch((): void => undefined);
    }
  };
}

export type HttpGraphQLResponse<T> = {
  /** The response status, or null when no response arrived. */
  httpStatus: number | null;
  data: T | null;
  /**
   * Body errors, each with `extensions.httpStatus` added. A non-2xx without
   * body errors becomes one `{ httpStatus }` error, a
   * request with no whole answer one `{ code: 'NETWORK' }` error, and an
   * answer without the data the query asked for one `{ code: 'INCOMPLETE_ANSWER' }` error.
   * A mutation answered with a 5xx or without its data carries `mayHaveApplied`.
   */
  errors: GraphQLError[];
};

export type PostGraphQLArgs = {
  endpoint: string;
  headers?: Record<string, string>;
  query: string;
  variables?: Record<string, unknown>;
  /** The operation to run, when the document holds more than one. */
  operationName?: string;
  fetchFn?: typeof fetch;
  /** Optional caller abort signal, combined with the run's signal. */
  signal?: AbortSignal;
  /** Optional per-request timeout cap in ms (bounded by backendRequest.timeLimitMs). */
  timeoutMs?: number;
  /**
   * The document is the caller's input, and its answer is shown as the server gave it: only the rule that holds for
   * every document is checked (an answer without errors has data), not the fields it asked for.
   */
  verbatim?: boolean;
};

const INCOMPLETE_ANSWER = 'INCOMPLETE_ANSWER';
const NO_DATA = 'without the data the query asked for';

const keyOf = (field: FieldNode): string => (field.alias ?? field.name).value;

// A field whose value the operation may leave out, so its absence says nothing.
const conditional = (field: FieldNode): boolean => Boolean(field.directives?.length);

/**
 * What the answer lacks of what the operation asked for, in words that fit "the backend answered …", or undefined.
 * An answer with no errors holds the data of every root field. A root connection, a field that selects its `nodes` or
 * `edges`, holds that list: the backend answers an empty list for no rows, and null only beside an error, so a null
 * there is a fault, never an empty list. A document this cannot read is left to the backend.
 */
function missingData(query: string, operationName: string | undefined, data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return NO_DATA;
  let operation: OperationDefinitionNode | undefined;
  try {
    operation = operationOf(query, operationName);
  } catch {
    return undefined;
  }
  const values = data as Record<string, unknown>;
  for (const field of operation?.selectionSet.selections ?? []) {
    if (field.kind !== Kind.FIELD || conditional(field)) continue;
    const key = keyOf(field);
    if (!(key in values)) return `without ${key}, which the query asked for`;
    const list = field.selectionSet?.selections.find(
      (inner): inner is FieldNode => inner.kind === Kind.FIELD && (inner.name.value === 'nodes' || inner.name.value === 'edges') && Boolean(inner.selectionSet) && !conditional(inner),
    );
    const value = values[key] as Record<string, unknown> | null;
    if (list && !Array.isArray(value?.[keyOf(list)])) return `without the list of ${key} the query asked for`;
  }
  return undefined;
}

/**
 * One GraphQL POST through backendFetch, its failures returned as errors. It throws only when the run's signal stops
 * the request: a stop is not an answer, so no caller classifies it or tries again.
 */
export async function postGraphQL<T>(args: PostGraphQLArgs): Promise<HttpGraphQLResponse<T>> {
  const request = JSON.stringify({
    query: args.query,
    variables: args.variables ?? {},
    ...(args.operationName === undefined ? {} : { operationName: args.operationName }),
  });
  let response: Response;
  try {
    response = await backendFetch(args.fetchFn, args.timeoutMs)(args.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...args.headers,
      },
      body: request,
      ...(args.signal ? { signal: args.signal } : {}),
    });
  } catch (err) {
    if (err instanceof NoAnswerError && err.reason === 'stopped') throw err;
    return { httpStatus: null, data: null, errors: [unansweredError(err)] };
  }

  const httpStatus = response.status;
  const retryAfter = retryAfterSeconds(response.headers?.get?.('Retry-After') ?? null);
  let body: { data?: T | null; errors?: GraphQLError[] } | null = null;
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = null;
  }

  const bodyErrors = Array.isArray(body?.errors) ? body.errors : [];
  // A 5xx says nothing of whether a change ran before the failure; a 429, or a 503 for an API not prepared yet,
  // refused it before it ran.
  const unsure = isChange(request) && httpStatus >= 500 && !bodyErrors.some(isNotPrepared) ? { mayHaveApplied: true } : {};
  const waited = retryAfter === undefined ? unsure : { retryAfterSeconds: retryAfter, ...unsure };
  if (bodyErrors.length > 0) {
    return {
      httpStatus,
      data: body?.data ?? null,
      errors: bodyErrors.map((error) => ({
        ...error,
        message: error?.message ?? '',
        extensions: { ...error?.extensions, httpStatus, ...waited },
      })),
    };
  }
  if (!response.ok || !body) {
    const text = response.statusText ? `: ${response.statusText}` : '';
    return {
      httpStatus,
      data: null,
      errors: [
        {
          message: response.ok ? `HTTP ${httpStatus}${text} (the body was not JSON)` : `HTTP ${httpStatus}${text}`,
          extensions: { httpStatus, ...waited, ...(response.ok && isChange(request) ? { mayHaveApplied: true } : {}) },
        },
      ],
    };
  }
  const missing = args.verbatim ? (body.data && typeof body.data === 'object' ? undefined : NO_DATA) : missingData(args.query, args.operationName, body.data);
  if (missing) {
    const ran = isChange(request) ? { mayHaveApplied: true } : {};
    return { httpStatus, data: null, errors: [{ message: missing, extensions: { code: INCOMPLETE_ANSWER, httpStatus, ...ran } }] };
  }
  return { httpStatus, data: body.data ?? null, errors: [] };
}

/**
 * An ORM adapter over `postGraphQL`: the SDK clients take it in place of their
 * FetchAdapter, and their failures then carry the status and code.
 */
export function statusAdapter(
  endpoint: string,
  headers?: Record<string, string>,
  fetchFn?: typeof fetch,
): GraphQLAdapter {
  let current = { ...headers };
  return {
    async execute<T>(document: string, variables?: Record<string, unknown>): Promise<QueryResult<T>> {
      const result = await postGraphQL<T>({ endpoint, headers: current, query: document, variables, fetchFn });
      return result.errors.length > 0
        ? { ok: false, data: null, errors: result.errors }
        : { ok: true, data: result.data as T, errors: undefined };
    },
    setHeaders(next: Record<string, string>) {
      current = { ...current, ...next };
    },
    getEndpoint: () => endpoint,
  };
}

export type BackendErrorKind = 'suspended' | 'auth' | 'forbidden' | 'rate-limited' | 'server' | 'network' | 'query' | 'refused' | 'graphql';

// The backend's own codes for a request it limits (admission-control.ts), which it answers with 429.
const LIMITED = new Set(['RATE_LIMITED', 'CONCURRENCY_LIMIT_REACHED']);

/** Whether the backend limited the request (a 429, or its code): the step is to wait. */
export const isRateLimited = (error: GraphQLError): boolean => LIMITED.has(codeOf(error) ?? '') || statusOf(error) === 429;

// The backend's code for an API whose schema it could not prepare (graphile.ts), answered with 503 before the
// operation reached it: its builds were busy, or a new database's setup kept changing it.
const isNotPrepared = (error: GraphQLError): boolean => codeOf(error) === 'SCHEMA_BUILD_UNAVAILABLE';

/** The seconds the backend asked to wait (its Retry-After), when it said. */
export function retryAfterOf(errors: readonly GraphQLError[]): number | undefined {
  const seconds = (errors ?? []).map((error) => error?.extensions?.retryAfterSeconds).find((value) => typeof value === 'number');
  return seconds as number | undefined;
}

/** The seconds a Retry-After header asks to wait: it holds seconds, or an HTTP date. */
export function retryAfterSeconds(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim());
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

// The code of a public error. An internal error may keep a public-looking
// code (FORBIDDEN) over a masked message, so its code means nothing.
const codeOf = (error: GraphQLError): string | undefined => {
  const code = error?.extensions?.code;
  return typeof code === 'string' && error?.extensions?.class !== 'internal' ? code : undefined;
};

// A code a server means for its caller is a word in capitals (FORBIDDEN, UNIQUE_VIOLATION). A database error's own
// code has a digit in its first word, so it is never named.
const PUBLIC_CODE = /^[A-Z]+(?:_[A-Z0-9]+)*$/;

// GraphQL refuses a query it cannot run before it reads any data, with a location in the query and no field path. Its
// words describe the caller's own query, so they are shown.
// The server gives a request error BAD_USER_INPUT when GraphQL gave it no code, and takes the request's values out of it.
const queryLocation = (error: GraphQLError): { line: number; column: number } | undefined => {
  const [first] = (error as { locations?: Array<{ line: number; column: number }> }).locations ?? [];
  const code = codeOf(error);
  return first && !(error as { path?: unknown }).path && !error.extensions?.errorId && (!code || code === 'BAD_USER_INPUT') ? first : undefined;
};

/**
 * The HTTP status of one error: the one the server put inside it
 * (`extensions.http`, since it answers every GraphQL request with HTTP 200),
 * else the response's own (`extensions.httpStatus`, added by `postGraphQL`),
 * else the one in the SDK FetchAdapter's "HTTP 503: …" message, which drops
 * the body.
 */
export function statusOf(error: GraphQLError): number | undefined {
  for (const status of [error?.extensions?.http, error?.extensions?.httpStatus]) {
    if (typeof status === 'number') return status;
  }
  const match = /^HTTP (\d{3})\b/.exec(error?.message ?? '');
  return match ? Number(match[1]) : undefined;
}

/**
 * What a failed backend answer says, by its code and status, first match
 * wins: the database is suspended or gone (`ACCESS_SUSPENDED`), no response,
 * the backend limiting requests (429), the backend failing (5xx), a rejected credential (401,
 * `UNAUTHENTICATED`), a refusal (403, `FORBIDDEN`), a query GraphQL refused before it ran (`query`),
 * another public code (`refused`), or an error without one (`graphql`).
 */
const SIGNED_OUT_CODES = new Set(['UNAUTHENTICATED', 'NOT_AUTHENTICATED', 'USER_NOT_AUTHENTICATED']);

/** Whether a public code says the request's sign-in has ended or is missing (packages/errors registry). */
export const isSignedOutCode = (code: string | undefined): boolean => SIGNED_OUT_CODES.has(code ?? '');

/** Whether an error says the backend did not accept the request's credential: one of those codes, or a 401. */
export const isSignedOut = (error: GraphQLError): boolean => statusOf(error) === 401 || isSignedOutCode(codeOf(error));

/** Whether a thrown SDK error carries an answer that says so. */
export const answersSignedOut = (err: unknown): boolean => {
  const errors = (err as { errors?: unknown } | null)?.errors;
  return Array.isArray(errors) && (errors as GraphQLError[]).some(isSignedOut);
};

export function classifyBackendErrors(errors: readonly GraphQLError[]): BackendErrorKind {
  const list = errors ?? [];
  const some = (test: (error: GraphQLError) => boolean) => list.some((error) => test(error));
  if (some((e) => codeOf(e) === 'ACCESS_SUSPENDED')) return 'suspended';
  if (some((e) => codeOf(e) === 'NETWORK')) return 'network';
  if (some(isRateLimited)) return 'rate-limited';
  if (
    some((e) => {
      const status = statusOf(e);
      return (status !== undefined && status >= 500) || codeOf(e) === INCOMPLETE_ANSWER;
    })
  ) {
    return 'server';
  }
  if (some(isSignedOut)) return 'auth';
  if (some((e) => statusOf(e) === 403 || codeOf(e) === 'FORBIDDEN')) return 'forbidden';
  if (list.length > 0 && list.every((e) => queryLocation(e) !== undefined)) return 'query';
  if (some((e) => PUBLIC_CODE.test(codeOf(e) ?? ''))) return 'refused';
  return 'graphql';
}

const CHECK_FIRST = 'Check whether the change was applied before you retry it.';

/** A failure the transport or the HTTP status decides, which reads the same on every request path. */
export interface TransportFailure {
  code: 'backend-unreachable' | 'rate-limited' | 'backend-error';
  /** What happened, in words that fit after "… failed: ". */
  detail: string;
  hint: string;
  /** False when a change may have been applied: the same call again could apply it twice. */
  retryable: boolean;
}

/**
 * The one reading of a request that failed below GraphQL: no whole answer (refused, cut short, past the time limit) is
 * `backend-unreachable`, the backend limiting requests (429) is `rate-limited`, and the backend failing (5xx, or an
 * answer without the data the query asked for) is `backend-error`; all three may be retried. Undefined when the
 * backend answered and its own errors decide.
 */
export function transportFailure(errors: readonly GraphQLError[]): TransportFailure | undefined {
  const detail = answerText(errors);
  const unsure = mayHaveApplied(errors) ? { hint: CHECK_FIRST, retryable: false } : undefined;
  switch (classifyBackendErrors(errors)) {
  case 'network':
    return { code: 'backend-unreachable', detail, hint: 'Check that the backend is running and that the endpoint is right, then retry.', retryable: true, ...unsure };
  case 'rate-limited': {
    const seconds = retryAfterOf(errors);
    return seconds === undefined
      ? { code: 'rate-limited', detail, hint: 'Wait a moment, then retry.', retryable: true }
      : { code: 'rate-limited', detail: `${detail}; it asks to wait ${seconds} seconds`, hint: `Wait ${seconds} seconds, then retry.`, retryable: true };
  }
  case 'server': {
    const seconds = retryAfterOf(errors);
    const hint = seconds === undefined ? 'Retry later' : `Wait ${seconds} seconds, then retry`;
    return { code: 'backend-error', detail, hint: `${hint}; if it keeps failing, tell the backend's operator.`, retryable: true, ...unsure };
  }
  default:
    return undefined;
  }
}

// One error in fixed words: a logged error by its id, else the words of a refused query, else the words the backend's
// error registry (@constructive-io/errors) ships for a public code, written for the person who sees them, else its
// public code, else its HTTP status.
function errorWords(error: GraphQLError): string {
  if (codeOf(error) === INCOMPLETE_ANSWER) return error.message;
  const id = error?.extensions?.errorId;
  if (typeof id === 'string') return `with an internal error (error id ${id})`;
  const at = queryLocation(error);
  if (at) return `with the query error at line ${at.line}, column ${at.column} (${error.message})`;
  const code = codeOf(error);
  if (code && getDefinition(code)?.class === 'public') return `"${format(code, contextOf(error)).replace(/\.$/, '')}"`;
  if (code && PUBLIC_CODE.test(code)) return `with the code ${code}`;
  const status = statusOf(error);
  return status === undefined || status === 200 ? 'with an error without a public code' : `with HTTP ${status}`;
}

const contextOf = (error: GraphQLError): ErrorContext => {
  const context = error?.extensions?.context;
  return context && typeof context === 'object' ? (context as ErrorContext) : {};
};

/** The error of a change that may have reached the backend before its answer was lost (unansweredError). */
export const lostChange = (errors: readonly GraphQLError[]): GraphQLError | undefined =>
  (errors ?? []).find((error) => error?.extensions?.mayHaveApplied === true);

const mayHaveApplied = (errors: readonly GraphQLError[]): boolean => lostChange(errors) !== undefined;

/** What a failed answer was, in the words of `answerWords`, and whether a change it asked for may have been applied. */
export function answerText(errors: readonly GraphQLError[]): string {
  return `${answerWords(errors)}${mayHaveApplied(errors) ? '; the change may have been applied all the same' : ''}`;
}

/**
 * What a failed answer was, in fixed words: each error's public code, HTTP status or error id. The text a server writes
 * is left out, since a server can pass the database's own text through, with internal table names and error codes.
 * Two texts are kept: a refused query's, which GraphQL writes about the query before it reads any data, and a request
 * that got no answer, whose text postGraphQL made from the local fetch failure.
 */
export function answerWords(errors: readonly GraphQLError[]): string {
  const list = errors ?? [];
  const unanswered = list.find((error) => codeOf(error) === 'NETWORK' && error?.extensions?.httpStatus === undefined);
  if (unanswered) return `the backend did not answer (${unanswered.message || 'no response'})`;
  const words = [...new Set(list.map(errorWords))];
  return `the backend answered ${words.length ? listed(words) : 'with an error without a public code'}`;
}

/** A thrown error in words that hold no server text: an SDK error by its GraphQL errors, any other by its own message. */
export function thrownText(err: unknown): string {
  const errors = (err as { errors?: unknown } | null)?.errors;
  if (Array.isArray(errors) && errors.length > 0) return answerText(errors as GraphQLError[]);
  return err instanceof Error ? err.message : String(err);
}
