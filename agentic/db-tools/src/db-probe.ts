import type { ToolFailure } from '@agentic-kit/harness';
import type { GraphQLAdapter, QueryResult } from '@constructive-io/graphql-query/runtime';
import { api } from '@constructive-io/sdk';

import { failureText, signedOutFailure } from './failure';
import { answerText, classifyBackendErrors, type GraphQLError, isRunStopped, NoAnswerError, pauseInRun, postGraphQL, retryAfterOf, thrownText } from './graphql-http';
import { getHost, noBackendReason, readAccount, readBackendConfig, replaceCall, reprovisionAdvice } from './host';
import { probeReadiness } from './readiness';


export type UnreachableCause = 'network' | 'server' | 'rate-limited' | 'auth' | 'error';

type ProbeNode = {
  id?: string;
  name?: string | null;
  ownerId?: string | null;
  hash?: string | null;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
};

export type DatabaseProbe =
  | { status: 'found'; databaseId: string; name?: string; ownerId?: string; hash?: string }
  | {
      status: 'suspended';
      databaseId: string;
      name?: string;
      ownerId?: string;
      hash?: string;
      suspendedAt: string;
      suspendedReason?: string;
    }
  | { status: 'missing'; databaseId: string }
  | { status: 'unreachable'; databaseId: string; cause: UnreachableCause; detail: string };

// A backend from before `hash` and the suspension columns.
const BASIC_SELECT = { id: true, name: true, ownerId: true } as const;
const SELECT = { ...BASIC_SELECT, hash: true, suspendedAt: true, suspendedReason: true } as const;
const NEWER_FIELD_RE = /\b(hash|suspended_?at|suspended_?reason)\b/i;

// Liveness probe for a bound database, on the platform api. Only 'missing'
// means the binding is dead: the backend answered and the account can't see
// the database (deleted, or access to it lost). 'suspended' means it exists
// and is held, so its data must not be replaced. 'unreachable' is any answer
// that says nothing about the database (no response, a failing backend, a
// rejected account credential, an error this probe doesn't know); recovery is
// a retry or a sign-in, never a reprovision.
//
// The probe authenticates with the ACCOUNT bearer, not an injected project key:
// the platform api rejects per-database keys, and the singular `database(id:)`
// field is gone from the current contract, so the lookup goes through the
// `databases` collection filter.
export async function probeDatabase(args: {
  endpoint: string;
  bearer: string;
  databaseId: string;
  signInHint?: string;
  post?: typeof postGraphQL;
}): Promise<DatabaseProbe> {
  const post = args.post ?? postGraphQL;
  const { databaseId } = args;
  const headers = { Authorization: `Bearer ${args.bearer}` };
  const adapter: GraphQLAdapter = {
    async execute<T>(query: string, variables?: Record<string, unknown>): Promise<QueryResult<T>> {
      const { data, errors } = await post<T>({ endpoint: args.endpoint, headers, query, variables });
      return errors.length > 0 ? { ok: false, data: null, errors } : { ok: true, data: data as T, errors: undefined };
    },
  };
  const { database } = api.createClient({ adapter });
  const ask = (select: typeof BASIC_SELECT | typeof SELECT) =>
    database.findMany({ select, where: { id: { equalTo: databaseId } }, first: 1 }).execute();

  let result = await ask(SELECT);
  if (result.ok === false && result.errors.some((e) => NEWER_FIELD_RE.test(e?.message ?? ''))) {
    result = await ask(BASIC_SELECT);
  }
  if (result.ok === false) return unreachable(databaseId, result.errors, args.signInHint);

  const nodes: ProbeNode[] | undefined = result.data?.databases?.nodes;
  if (!Array.isArray(nodes)) {
    return { status: 'unreachable', databaseId, cause: 'error', detail: 'the backend answered without a databases list' };
  }
  const node = nodes[0];
  if (!node) return { status: 'missing', databaseId };
  const found = {
    databaseId,
    name: node.name ?? undefined,
    ownerId: node.ownerId ?? undefined,
    hash: node.hash ?? undefined,
  };
  if (node.suspendedAt) {
    return {
      status: 'suspended',
      ...found,
      suspendedAt: node.suspendedAt,
      suspendedReason: node.suspendedReason ?? undefined,
    };
  }
  return { status: 'found', ...found };
}

function unreachable(databaseId: string, errors: GraphQLError[], signInHint?: string): DatabaseProbe {
  const detail = answerText(errors);
  switch (classifyBackendErrors(errors)) {
  case 'network':
    return { status: 'unreachable', databaseId, cause: 'network', detail };
  case 'server':
    return { status: 'unreachable', databaseId, cause: 'server', detail };
  case 'rate-limited': {
    const seconds = retryAfterOf(errors);
    return { status: 'unreachable', databaseId, cause: 'rate-limited', detail: seconds === undefined ? detail : `${detail}; it asks to wait ${seconds} seconds` };
  }
  case 'auth':
  case 'forbidden':
    // A rejected ACCOUNT credential is never evidence the binding is dead.
    return {
      status: 'unreachable',
      databaseId,
      cause: 'auth',
      detail: `the account credential was rejected (${detail}). ${signInHint ?? 'Sign in again, then retry.'}`,
    };
  default:
    return { status: 'unreachable', databaseId, cause: 'error', detail };
  }
}

/**
 * Whether a database the platform still lists still has its schemas. A row whose app_public schema is gone is a
 * phantom: the database cannot be built or read, and the fix is to provision a new one. The check is best-effort: an
 * answer it cannot get leaves the database's liveness to the probe.
 */
export type DatabaseSchemaProbe = { status: 'present' } | { status: 'phantom' } | { status: 'unknown'; detail: string };

/** A database the platform still lists whose app_public schema is gone: nothing can be built or read from it. */
export function phantomFailure(databaseId: string): ToolFailure {
  const host = getHost();
  return {
    code: 'schema-unresolved',
    message: `Database ${databaseId} exists on the backend, but its app_public schema is gone, so it is a phantom: the row remains while nothing can be built or read from it.`,
    hint: reprovisionAdvice(host),
    ...replaceCall(host),
  };
}

export const DATA_PLANE_PROVISION_DEADLINE_MS = 90_000;
export const DATA_PLANE_GRACE_MS = 10_000;
const DEFAULT_DATA_PLANE_POLL_MS = 1_000;

export type DataPlaneWait =
  | { status: 'present' }
  | { status: 'unrouted' }
  | { status: 'unknown'; detail: string };

export type AwaitDataPlaneOptions = {
  deadlineMs: number;
  pollMs?: number;
  signal?: AbortSignal;
  post?: typeof postGraphQL;
};

/**
 * Whether a database's app endpoint still serves a schema. The platform's `schema` rows are metadata: dropping the
 * physical schemas leaves them behind, so a metadata read calls a phantom live. The app endpoint is the truth: a
 * database with its schemas gone answers 404, or a masked internal error, and cannot build or read anything. A network
 * failure, a rate limit or a refused credential says nothing about the schema, so the answer is unknown.
 */
export async function probeDatabaseDataPlane(
  dataEndpoint: string,
  options: { post?: typeof postGraphQL; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<DatabaseSchemaProbe> {
  const post = options.post ?? postGraphQL;
  const answer = await probeReadiness(dataEndpoint, post, {
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  if (answer.errors.length === 0) {
    return answer.data?.__typename
      ? { status: 'present' }
      : { status: 'unknown', detail: 'the app endpoint answered without a GraphQL type name' };
  }
  if (answer.httpStatus === 404) return { status: 'phantom' };
  switch (classifyBackendErrors(answer.errors)) {
  case 'auth':
  case 'forbidden':
  case 'suspended':
    // The endpoint answered: the schema is there, and the refusal is about the caller or the hold.
    return { status: 'present' };
  case 'server':
    // An HTTP 200 masked internal error can be a transient backend/pool failure, not a dropped schema;
    // leave it unknown so callers fall back to platform schema metadata rather than advising db recreate.
    return { status: 'unknown', detail: answerText(answer.errors) };
  default:
    return { status: 'unknown', detail: answerText(answer.errors) };
  }
}

/**
 * Poll `probeDatabaseDataPlane` until an HTTP 404 clears or `deadlineMs` expires.
 * Returns `present` once the data plane answers, `unknown` on a non-404 probe failure,
 * and `unrouted` when 404 persists through the deadline. Throws `NoAnswerError('stopped')` when cancelled.
 */
export async function awaitDataPlane(
  dataEndpoint: string,
  options: AwaitDataPlaneOptions,
): Promise<DataPlaneWait> {
  const { deadlineMs, signal, post } = options;
  const pollMs = options.pollMs ?? DEFAULT_DATA_PLANE_POLL_MS;
  const deadline = Date.now() + Math.max(0, deadlineMs);
  let finalProbe = false;
  for (;;) {
    if (isRunStopped(signal)) {
      throw new NoAnswerError('stopped', 'the run was stopped', false, false);
    }
    const budget = deadline - Date.now();
    const probe = await probeDatabaseDataPlane(dataEndpoint, {
      ...(post ? { post } : {}),
      ...(signal ? { signal } : {}),
      ...(deadlineMs > 0 ? { timeoutMs: Math.max(1, budget) } : {}),
    });
    if (probe.status === 'present') return { status: 'present' };
    if (probe.status === 'unknown') return probe;
    const remaining = deadline - Date.now();
    if (remaining <= 0 || finalProbe) return { status: 'unrouted' };
    let delay = pollMs;
    if (remaining <= pollMs) {
      delay = Math.floor(remaining / 2);
      if (delay <= 0) return { status: 'unrouted' };
      finalProbe = true;
    }
    if (await pauseInRun(delay, signal)) {
      throw new NoAnswerError('stopped', 'the run was stopped', false, false);
    }
  }
}

/** One published endpoint of a database, by the name its binding gives it (`app`, `auth`, …). */
export type TenantEndpoint = { name: string; endpoint: string };

/** An endpoint that gave no answer yet, and what came instead. */
export type UnansweredEndpoint = TenantEndpoint & { detail: string };

export type TenantEndpointsWait =
  | { status: 'answering' }
  | { status: 'unanswered'; unanswered: UnansweredEndpoint[] };

export type AwaitTenantEndpointsOptions = AwaitDataPlaneOptions & {
  /** Told once, with the endpoints still being waited for, when the first round leaves some unanswered. */
  onWaiting?: (unanswered: readonly UnansweredEndpoint[]) => void;
};

/**
 * Whether a published endpoint answers at all. A host the platform has not finished routing refuses the connection,
 * fails its TLS handshake, or answers 404, 5xx or a page that is not GraphQL from the gateway in front of it; none of
 * those is an answer. A refusal by the endpoint itself (sign in, forbidden, rate limit) is: it shows it is serving.
 */
export async function probeEndpointAnswer(
  endpoint: string,
  options: { post?: typeof postGraphQL; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ answered: boolean; detail: string }> {
  const answer = await probeReadiness(endpoint, options.post ?? postGraphQL, {
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
  });
  if (answer.errors.length === 0) return { answered: true, detail: '' };
  if (answer.httpStatus === 404) return { answered: false, detail: 'HTTP 404' };
  switch (classifyBackendErrors(answer.errors)) {
  case 'network':
  case 'server':
  // An error with no public code, such as a page that is not JSON from whatever stands in for the host.
  case 'graphql':
    return { answered: false, detail: answerText(answer.errors) };
  default:
    return { answered: true, detail: '' };
  }
}

/**
 * Poll every endpoint in `endpoints` until each one answers or `deadlineMs` expires. Returns `answering` once all of
 * them do, and `unanswered` with the ones still silent at the deadline. Throws `NoAnswerError('stopped')` when
 * cancelled.
 */
export async function awaitTenantEndpoints(
  endpoints: readonly TenantEndpoint[],
  options: AwaitTenantEndpointsOptions,
): Promise<TenantEndpointsWait> {
  const { deadlineMs, signal, post, onWaiting } = options;
  const pollMs = options.pollMs ?? DEFAULT_DATA_PLANE_POLL_MS;
  const deadline = Date.now() + Math.max(0, deadlineMs);
  let waiting: readonly TenantEndpoint[] = endpoints;
  let told = false;
  for (;;) {
    if (isRunStopped(signal)) {
      throw new NoAnswerError('stopped', 'the run was stopped', false, false);
    }
    const budget = deadline - Date.now();
    const probes = await Promise.all(
      waiting.map(async (target) => ({
        target,
        probe: await probeEndpointAnswer(target.endpoint, {
          ...(post ? { post } : {}),
          ...(signal ? { signal } : {}),
          ...(deadlineMs > 0 ? { timeoutMs: Math.max(1, budget) } : {}),
        }),
      })),
    );
    const unanswered = probes.flatMap(({ target, probe }) => (probe.answered ? [] : [{ ...target, detail: probe.detail }]));
    if (unanswered.length === 0) return { status: 'answering' };
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { status: 'unanswered', unanswered };
    if (!told) {
      told = true;
      onWaiting?.(unanswered);
    }
    waiting = unanswered.map(({ name, endpoint }) => ({ name, endpoint }));
    if (await pauseInRun(Math.min(pollMs, remaining), signal)) {
      throw new NoAnswerError('stopped', 'the run was stopped', false, false);
    }
  }
}

/**
 * Whether the database still has its schemas, from its app endpoint when the caller knows it, else from the platform's
 * schema rows. The data plane wins: it is the only answer that sees a physical schema drop.
 */
export async function probeDatabaseSchemas(databaseId: string, options: { dataEndpoint?: string } = {}): Promise<DatabaseSchemaProbe> {
  if (options.dataEndpoint) {
    const physical = await probeDatabaseDataPlane(options.dataEndpoint);
    if (physical.status !== 'unknown') return physical;
  }
  const host = getHost();
  const backendRead = readBackendConfig(host);
  if (backendRead.kind === 'failed') return { status: 'unknown', detail: failureText(backendRead.failure) };
  const accountRead = await readAccount(host, backendRead.value);
  if (accountRead.kind === 'failed') return { status: 'unknown', detail: failureText(accountRead.failure) };
  const account = accountRead.value;
  const bearer = account?.apiKey ?? account?.accessToken;
  const endpoint = backendRead.value?.apiEndpoint;
  if (!bearer || !endpoint) return { status: 'unknown', detail: noBackendReason(host.signInHint) };
  try {
    const client = api.createClient({ endpoint, headers: { Authorization: `Bearer ${bearer}` } });
    const result = await client.schema
      .findMany({ select: { id: true, name: true }, where: { databaseId: { equalTo: databaseId } } })
      .execute();
    if (!result.ok) return { status: 'unknown', detail: answerText(result.errors ?? []) };
    const names = (result.data.schemas?.nodes ?? []).map((node) => node.name);
    return names.includes('app_public') ? { status: 'present' } : { status: 'phantom' };
  } catch (err) {
    return { status: 'unknown', detail: thrownText(err) };
  }
}

/**
 * Probe a database with the host's account bearer on its configured control
 * endpoint (never a project-pinned one). Without a bearer the answer is
 * unreachable with cause 'auth'.
 */
export async function probeBoundDatabase(databaseId: string): Promise<DatabaseProbe> {
  const host = getHost();
  // A host that cannot give its backend (a wrong override, an incomplete
  // context) fails both reads; its own reason must win over "sign in".
  const backendRead = readBackendConfig(host);
  if (backendRead.kind === 'failed') {
    return { status: 'unreachable', databaseId, cause: 'error', detail: failureText(backendRead.failure) };
  }
  const accountRead = await readAccount(host, backendRead.value);
  if (accountRead.kind === 'failed') {
    return { status: 'unreachable', databaseId, cause: 'auth', detail: failureText(accountRead.failure) };
  }
  const account = accountRead.value;
  const bearer = account?.apiKey ?? account?.accessToken;
  if (!bearer) {
    return {
      status: 'unreachable',
      databaseId,
      cause: 'auth',
      detail: failureText(signedOutFailure(host.signInHint)),
    };
  }
  const endpoint = backendRead.value?.apiEndpoint;
  if (!endpoint) {
    return { status: 'unreachable', databaseId, cause: 'error', detail: noBackendReason(host.signInHint) };
  }
  return probeDatabase({
    endpoint,
    bearer,
    databaseId,
    signInHint: host.signInHint,
  });
}
