// Provisioning a project's database without ever creating a second one by
// accident. Every step runs under a per-project lock, and:
//  - a binding is DATABASE_ID alone: it is probed, then kept (and healed) or
//    refused, never provisioned over;
//  - replace mode swaps a binding only if it is still the one the caller saw,
//    and never one that is live (host path) or suspended;
//  - a recorded ticket that reads back empty, or a call that lost its ticket,
//    finds an in-flight provision of the same name before anything new is
//    requested, and a completed one is only reported (binding it is `adopt`);
//  - the host writes the project file before the shared store link, so a failed folder write leaves no orphan project entry.

import { realpathSync } from 'node:fs';
import path from 'node:path';

import type { PlanAgent, PlanDatabase, PlanTarget, ToolFailure } from '@agentic-kit/harness';

import { prewarmAppWorkspaceForHost, run, type RunCommand } from '../app-workspace';
import { awaitTenantEndpoints, DATA_PLANE_PROVISION_DEADLINE_MS, type DatabaseProbe, probeDatabase, type TenantEndpoint, type UnansweredEndpoint } from '../db-probe';
import { failureText, noBackendFailure, type Result, signedOutFailure, suggest } from '../failure';
import { answersSignedOut, answerWords, type GraphQLError, lostChange, NoAnswerError, thrownText, transportFailure, unansweredError } from '../graphql-http';
import { getHost, readAccount, readBackendConfig, replaceCall, reprovisionAdvice, type ToolsHost } from '../host';
import { projectBindingFromFile } from '../project-binding';
import {
  abandonedTickets,
  archivePendingTicket,
  bindProject,
  clearPendingTicket,
  type PendingTicket,
  PROJECT_FILE,
  type ProjectFile,
  projectIdForBinding,
  readProjectFile,
  recordAbandoned,
  recordPendingTicket,
  updateProjectFile,
} from '../project-file';
import { type HostProjectStore, upsertProjectApi } from '../project-store';
import { projectApiEntry } from '../run-codegen/endpoints';
import { selectProvisionCredential } from './credential';
import { loadProvisionManifest } from './manifest';
import { selectProvisionRequest } from './preset-match';
import { SITE_HOSTING_MODULES } from './presets';
import {
  createProvisionExecutor,
  isFinalTicketError,
  isTicketInFlight,
  isTicketUniqueViolation,
  isTransientProvisionError,
  ProvisionJobError,
  ProvisionPendingError,
  ProvisionSignedOutError,
  type ProvisionTicket,
  ProvisionTicketLostError,
  requestDatabaseProvision,
  ticketRefusalCode,
} from './request-database';
import { type ProvisionOverlay, resolveProvisionModules } from './resolve';


export type ProvisionInput = {
  databaseName: string;
  /** `ensure` keeps a live binding; `replace` swaps the binding for a new database. */
  mode?: 'ensure' | 'replace';
  /**
   * Replace mode: the DATABASE_ID the caller expects bound (null: none). Any
   * other binding fails `binding-changed`. Undefined replaces whatever is bound.
   */
  replaces?: string | null;
  /** Host only: stop following an in-flight provision and request a new one. */
  abandonPending?: boolean;
  /**
   * Host only: bind this database, which the signed-in account owns and is
   * active, without requesting one (recovery after `name-taken`).
   */
  adopt?: string;
  /**
   * Include tenant static site-hosting modules (`storage_module`, `domain_module`,
   * `route_module`, `site_surface_module` scoped to `database` / `api_name: 'api'`)
   * so `constructive app deploy` can publish static builds directly to this database.
   */
  withSite?: boolean;
};

export type ProvisionFailureCode =
  | 'signed-out'
  | 'backend-unreachable'
  | 'backend-error'
  | 'rate-limited'
  | 'db-missing'
  | 'db-suspended'
  | 'account-mismatch'
  | 'binding-live'
  | 'binding-changed'
  | 'pending-other'
  | 'ticket-lost'
  | 'provision-stuck'
  | 'name-taken'
  | 'binding-not-saved'
  | 'binding-write-failed'
  | 'reprovision-not-allowed'
  | 'no-backend'
  | 'invalid-input'
  | 'missing-credentials'
  | 'plan-required'
  | 'limit-reached'
  | 'failed';

export type ProvisionDatabaseDetails = {
  success: boolean;
  message: string;
  /** Why it failed; absent on success and on a pending result. */
  code?: ProvisionFailureCode;
  databaseId?: string;
  databaseName?: string;
  ownerId?: string;
  /** True when an existing live binding was kept: nothing changed. */
  skipped?: boolean;
  /**
   * True when the call stopped waiting while the provision is still running.
   * Calling again with the same database_name resumes it.
   */
  pending?: boolean;
  /** The provision ticket, on a pending or stuck result. */
  ticketId?: string;
  /** True when this call finished a provision an earlier call had started. */
  resumed?: boolean;
  /** True when that provision was found on the backend by name, not in the project file. */
  recovered?: boolean;
  /** The database the new binding replaced (replace mode). */
  replaced?: string;
  /** With `name-taken`: a database of this account holds the name. Never bound automatically. */
  heldBy?: { databaseId: string; yours: boolean; createdAt?: string };
  /**
   * On a failed call: true when the prewarm, which starts with the request,
   * prepared packages/app (scaffold and install) before the call ended.
   */
  appWorkspacePrepared?: boolean;
};

type Details = ProvisionDatabaseDetails;

// A result while it travels inside this module: the details, and on a failed
// or pending call its failure, which the entry points hand to the tool only,
// so `details` keeps its shape.
type Outcome = Details & { failure?: ToolFailure };

type Why = Omit<ToolFailure, 'code'>;

function refuse(code: ProvisionFailureCode, why: Why, extra: Partial<Details> = {}): Outcome {
  const failure: ToolFailure = { ...why, code };
  return { ...extra, success: false, message: failureText(failure), code, failure };
}

function withoutFailure({ failure: _failure, ...details }: Outcome): Details {
  return details;
}

const PROBE_CODE = { network: 'backend-unreachable', server: 'backend-error', error: 'backend-error', 'rate-limited': 'rate-limited' } as const;

// A probe the backend could not answer: a rejected account credential needs a
// sign-in, which the probe's detail already asks for; anything else, a retry.
function unanswered(
  probe: Extract<DatabaseProbe, { status: 'unreachable' }>,
  message: string,
  hint: string,
  extra: Partial<Details> = {},
): Outcome {
  return probe.cause === 'auth'
    ? refuse('signed-out', { message }, extra)
    : refuse(PROBE_CODE[probe.cause], { message, hint, retryable: true }, extra);
}

const today = () => new Date().toISOString().slice(0, 10);
const noop = (): void => undefined;

/**
 * Pending results recorded for one ticket before provision_database stops
 * following it. At the default 240 s deadline that is about 20 minutes.
 */
export const MAX_PENDING_ATTEMPTS = 5;

/** The binding of `cwd`, empty when it has none; a file with a value not of its form is a failure. */
async function readBinding(cwd: string): Promise<Result<ProjectFile>> {
  const file = await readProjectFile(cwd);
  return file.kind === 'failed' ? file : { kind: 'ok', value: file.value ?? {} };
}

/** The project store provisioning writes through, or why it cannot bind. */
function projectStoreOf(host: ToolsHost): Result<HostProjectStore> {
  try {
    const store = host.projectStore?.();
    if (!store) {
      return { kind: 'failed', failure: { code: 'failed', message: 'This host has no shared project store, so the database link cannot be written.' } };
    }
    return { kind: 'ok', value: store };
  } catch (err) {
    return { kind: 'failed', failure: { code: 'failed', message: `The shared project store could not be opened: ${thrownText(err)}` } };
  }
}

/** The database `cwd` is bound to on the selected network, as a plan names it. */
async function boundDatabase(cwd: string, store: HostProjectStore, network: string): Promise<Result<PlanDatabase | undefined>> {
  const binding = await readBinding(cwd);
  if (binding.kind === 'failed') return binding;
  const linked = projectBindingFromFile(binding.value, network, store);
  if (linked.kind === 'failed') {
    return linked.failure.code === 'not-bound' ? { kind: 'ok', value: undefined } : linked;
  }
  return { kind: 'ok', value: { name: linked.value.api.name, id: linked.value.databaseId } };
}

type ProvisionAccess = { apiEndpoint: string; modulesEndpoint: string; credential: { ownerId: string; bearer: string }; email?: string; agent?: PlanAgent };

/**
 * The backend and the account a provision runs with, or why it cannot run.
 * The host's backend config is the only endpoint source: the account bearer
 * provisions with it, so an ambient env var or a guessed default must never
 * redirect it. Every project provisions UNDER the account (requestDatabase
 * owns the database to the JWT user).
 */
async function provisionAccess(host: ToolsHost): Promise<Result<ProvisionAccess>> {
  const backendRead = readBackendConfig(host);
  if (backendRead.kind === 'failed') return { kind: 'failed', failure: { ...backendRead.failure, code: 'no-backend' } };
  const accountRead = await readAccount(host, backendRead.value);
  if (accountRead.kind === 'failed') return { kind: 'failed', failure: { ...accountRead.failure, code: 'signed-out' } };
  const credential = selectProvisionCredential(accountRead.value);
  if (!credential) return { kind: 'failed', failure: signedOutFailure(host.signInHint) };
  const apiEndpoint = backendRead.value?.apiEndpoint;
  const modulesEndpoint = backendRead.value?.modulesEndpoint;
  if (!apiEndpoint || !modulesEndpoint) {
    const noBackend = noBackendFailure(host.signInHint);
    return { kind: 'failed', failure: { ...noBackend, message: `Cannot provision a database: ${noBackend.message}` } };
  }
  const account = accountRead.value;
  return {
    kind: 'ok',
    value: { apiEndpoint, modulesEndpoint, credential, ...(account?.email ? { email: account.email } : {}), ...(account?.agent ? { agent: account.agent } : {}) },
  };
}

/**
 * What provision_database and replace_database check before they change
 * anything: a backend and an account to provision under, and a binding whose
 * values are of their form. They act on no bound database; a replace names
 * the one the directory leaves.
 */
export async function provisionDatabaseReady(replace: boolean, cwd: string): Promise<Result<PlanTarget>> {
  const access = await provisionAccess(getHost());
  if (access.kind === 'failed') return access;
  const host = getHost();
  const storeRead = projectStoreOf(host);
  if (storeRead.kind === 'failed') return storeRead;
  const network = host.endpointNetwork?.();
  if (!network) {
    return { kind: 'failed', failure: { code: 'no-backend', message: 'No network context is chosen, so the project database link cannot be resolved.' } };
  }
  const bound = await boundDatabase(cwd, storeRead.value, network);
  if (bound.kind === 'failed') return bound;
  const replaces = replace ? bound.value : undefined;
  return {
    kind: 'ok',
    value: {
      kind: 'account',
      apiEndpoint: access.value.apiEndpoint,
      account: {
        userId: access.value.credential.ownerId,
        ...(access.value.email ? { email: access.value.email } : {}),
        ...(access.value.agent ? { agent: access.value.agent } : {}),
      },
      ...(replaces ? { replaces } : {}),
    },
  };
}

// requestDatabase requires the routing domain as input. It does not describe the published URLs.
function provisionDomain(apiEndpoint: string): string {
  try {
    const { hostname } = new URL(apiEndpoint);
    // A bare IP host has no domain hierarchy to strip: dropping its first label
    // ('192.168.1.10' -> '168.1.10') would yield a garbage domain. Use it verbatim.
    if (hostname.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return hostname;
    const parts = hostname.split('.');
    return parts.length > 1 ? parts.slice(1).join('.') : parts.join('.');
  } catch {
    return 'localhost';
  }
}

// The host's poll deadline when it's a positive number, else the default.
function pollDeadline(ms: number | undefined): number | undefined {
  return typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

// ---- per-project lock ----------------------------------------------------

const projectLocks = new Map<string, Promise<void>>();

// One provision per project at a time: a second call waits, then sees what
// the first one left (a binding, a recorded ticket) instead of racing it.
// The key is resolved synchronously, so a call takes its place in the queue
// before it yields and calls queue in call order.
function lockKey(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return path.resolve(cwd);
  }
}

async function withProjectLock<T>(cwd: string, fn: () => Promise<T>): Promise<T> {
  const key = lockKey(cwd);
  const previous = projectLocks.get(key) ?? Promise.resolve();
  let release: () => void = noop;
  const done = new Promise<void>((resolve) => (release = resolve));
  const tail = previous.then(() => done);
  projectLocks.set(key, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (projectLocks.get(key) === tail) projectLocks.delete(key);
  }
}

// ---- the run ---------------------------------------------------------------

type Run = {
  host: ToolsHost;
  cwd: string;
  name: string;
  mode: 'ensure' | 'replace';
  withSite?: boolean;
  apiEndpoint: string;
  modulesEndpoint: string;
  bearer: string;
  ownerId: string;
  endpointNetwork: string | null | undefined;
  projectStore: HostProjectStore;
  viaTool: boolean;
  signal?: AbortSignal;
  executor: ReturnType<typeof createProvisionExecutor>;
  probe(databaseId: string): Promise<DatabaseProbe>;
};

/**
 * Provision the project's database, or keep the one it is bound to. The host
 * entry point: replace mode refuses a live binding here, and `abandonPending`
 * and `adopt` are honoured.
 */
export async function provisionDatabase(
  input: ProvisionInput,
  ctx: { cwd: string; signal?: AbortSignal },
  exec: RunCommand = run,
): Promise<Details> {
  return withoutFailure(await withProjectLock(ctx.cwd, () => provision(input, ctx.cwd, exec, false, ctx.signal)));
}

/**
 * The entry point of provision_database and replace_database: a replace may
 * replace a live binding (a clean rebuild), unless the host turned tool
 * reprovisioning off.
 */
export async function provisionFromTool(
  input: Pick<ProvisionInput, 'databaseName' | 'mode' | 'replaces' | 'withSite'>,
  ctx: { cwd: string; signal?: AbortSignal },
  exec: RunCommand = run,
): Promise<{ details: Details; failure?: ToolFailure }> {
  const outcome = await withProjectLock(ctx.cwd, () => provision(input, ctx.cwd, exec, true, ctx.signal));
  return { details: withoutFailure(outcome), ...(outcome.failure ? { failure: outcome.failure } : {}) };
}

async function provision(
  input: ProvisionInput,
  cwd: string,
  exec: RunCommand,
  viaTool: boolean,
  signal?: AbortSignal,
): Promise<Outcome> {
  const name = input.databaseName?.trim();
  if (!name) return refuse('invalid-input', { message: 'The database needs a name.' });

  const host = getHost();
  const access = await provisionAccess(host);
  if (access.kind === 'failed') {
    const { code, ...why } = access.failure;
    return refuse(code as ProvisionFailureCode, why);
  }
  const { apiEndpoint, modulesEndpoint, credential } = access.value;
  let endpointNetwork: string | null | undefined;
  try {
    endpointNetwork = host.endpointNetwork?.();
  } catch {
    endpointNetwork = undefined;
  }

  const storeRead = projectStoreOf(host);
  if (storeRead.kind === 'failed') {
    const { code, ...why } = storeRead.failure;
    return refuse(code as ProvisionFailureCode, why);
  }
  if (!endpointNetwork) {
    return refuse('no-backend', { message: 'No network context is chosen, so the project database link cannot be written.' });
  }
  const binding = await readBinding(cwd);
  if (binding.kind === 'failed') return refuse('missing-credentials', binding.failure);
  const file = binding.value;
  const linked = projectBindingFromFile(file, endpointNetwork, storeRead.value);
  if (linked.kind === 'failed' && linked.failure.code !== 'not-bound') {
    const { code, ...why } = linked.failure;
    return refuse(code === 'missing-credentials' ? 'missing-credentials' : 'failed', why);
  }
  const bound = linked.kind === 'ok' ? linked.value.databaseId : undefined;
  const r: Run = {
    host,
    cwd,
    name,
    mode: input.mode ?? 'ensure',
    withSite: input.withSite,
    apiEndpoint,
    modulesEndpoint,
    bearer: credential.bearer,
    ownerId: credential.ownerId,
    endpointNetwork,
    projectStore: storeRead.value,
    viaTool,
    signal,
    executor: createProvisionExecutor({ apiEndpoint, modulesEndpoint, bearer: credential.bearer }),
    // The probe carries the account bearer, so it only ever targets the
    // app-configured backend.
    probe: (databaseId) =>
      probeDatabase({ endpoint: apiEndpoint, bearer: credential.bearer, databaseId, signInHint: host.signInHint }),
  };

  let replaced: string | undefined;
  if (r.mode === 'replace') {
    const refusal = await checkReplace(r, input, bound);
    if (refusal) return refusal;
    replaced = bound;
  } else if (bound) {
    return keepBinding(r, file, bound, input.adopt);
  }

  if (input.adopt) {
    const prewarm = startPrewarm(r, exec);
    return afterPrewarm(await bindDatabase(r, { databaseId: input.adopt, replaced, adopted: true }, prewarm), prewarm);
  }
  return requestAndBind(r, input, file, replaced, exec);
}

// ---- ensure: keep the binding --------------------------------------------

async function keepBinding(r: Run, file: ProjectFile, bound: string, adopt?: string): Promise<Outcome> {
  const probe = await r.probe(bound);
  if (probe.status === 'unreachable') {
    return unanswered(
      probe,
      `Cannot verify the database this project is bound to (ID ${bound}): ${probe.detail}.`,
      "Retry once the backend answers; don't reprovision on an unreachable backend.",
      { databaseId: bound },
    );
  }
  if (probe.status === 'missing') {
    return refuse(
      'db-missing',
      {
        message: `This project is bound to a database (ID ${bound}) that no longer exists on this backend, or that this account lost access to.`,
        hint: reprovisionAdvice(r.host),
        ...replaceCall(r.host),
      },
      { databaseId: bound },
    );
  }
  if (probe.ownerId && probe.ownerId !== r.ownerId) {
    return refuse(
      'account-mismatch',
      {
        message: `This project is bound to a database (ID ${bound}) that was provisioned under a different account than the one signed in.`,
        hint: reprovisionAdvice(r.host),
        ...replaceCall(r.host),
      },
      { databaseId: bound },
    );
  }
  if (probe.status === 'suspended') {
    return refuse('db-suspended', { message: suspendedText(bound, probe) }, { databaseId: bound });
  }
  if (adopt && adopt !== bound) {
    return refuse(
      'binding-live',
      {
        message: `This project is bound to a live database already (ID ${bound}), so it cannot be bound to another one.`,
        hint: 'Use replace mode to swap it.',
      },
      { databaseId: bound },
    );
  }

  // The database answered on this backend under this account. Keep the shared link in place; the folder file only
  // gains the project id when the link was written before the folder write finished.
  const databaseName = probe.name || r.name;
  const ownerId = probe.ownerId ?? r.ownerId;
  const saved = await saveBinding(r, bound, undefined, databaseName);
  if (saved.outcome) {
    if (!saved.writeError) return saved.outcome;
    return refuse(
      'failed',
      {
        message: `The database this project is bound to (ID ${bound}) was found on this backend, but its project id could not be written to ${PROJECT_FILE}: ${saved.writeError}. Its endpoints were not stored.`,
        hint: 'Fix the project file or the link it is written through, then call again.',
      },
      { databaseId: bound, databaseName, ownerId, skipped: true },
    );
  }

  const advice = r.host.toolReprovision === false ? '' : ' Replacing it with a new database is a separate change, only for an explicit clean rebuild.';
  return {
    success: true,
    message: `This project is bound already to a live database of this account (ID ${bound}), so nothing was created.${advice}`,
    databaseId: bound,
    databaseName,
    ownerId,
    skipped: true,
  };
}

function suspendedText(databaseId: string, probe: Extract<DatabaseProbe, { status: 'suspended' }>): string {
  const why = probe.suspendedReason ? ` (${probe.suspendedReason})` : '';
  return `The database this project is bound to (ID ${databaseId}) is suspended${why} since ${probe.suspendedAt}. Its data is kept, so it isn't replaced; nothing can read or change it until the suspension is lifted.`;
}

// ---- replace: compare and swap -------------------------------------------

async function checkReplace(r: Run, input: ProvisionInput, bound: string | undefined): Promise<Outcome | null> {
  if (r.viaTool && r.host.toolReprovision === false) {
    return refuse('reprovision-not-allowed', {
      message: "This project's database is not replaced here: the app replaces a database only after the user approves it.",
      hint: reprovisionAdvice(r.host),
    });
  }
  const expected = input.replaces === undefined ? bound : input.replaces || undefined;
  if ((expected ?? '') !== (bound ?? '')) {
    return refuse(
      'binding-changed',
      {
        message: `This project's binding changed (it names ${bound ? `database ${bound}` : 'no database'}, and the plan expected ${expected ? `database ${expected}` : 'none'}), so nothing was replaced.`,
      },
      { databaseId: bound },
    );
  }
  if (!bound) return null;

  const probe = await r.probe(bound);
  if (probe.status === 'unreachable') {
    return unanswered(
      probe,
      `Cannot verify the database being replaced (ID ${bound}): ${probe.detail}.`,
      'Retry once the backend answers.',
      { databaseId: bound },
    );
  }
  if (probe.status === 'suspended') {
    return refuse('db-suspended', { message: suspendedText(bound, probe) }, { databaseId: bound });
  }
  // A missing or foreign-owned binding is replaced; a live one of this account
  // only through the tool's explicit rebuild.
  if (probe.status === 'found' && (!probe.ownerId || probe.ownerId === r.ownerId) && !r.viaTool) {
    return refuse(
      'binding-live',
      { message: `The database this project is bound to (ID ${bound}) is live under this account, so it wasn't replaced.` },
      { databaseId: bound },
    );
  }
  return null;
}

// ---- request, resume, recover --------------------------------------------

type Lookup = { inFlight: ProvisionTicket[]; refusal?: Outcome; problem?: string };

const errorsOf = (err: unknown): GraphQLError[] => (err as { errors?: GraphQLError[] } | null)?.errors ?? [];

// The account's in-flight provisions of this name, newest first. A lookup that
// can't reach the backend refuses (nothing may be requested blind); one that
// gets another error leaves the caller to decide.
async function findInFlight(r: Run, skip: ReadonlySet<string>): Promise<Lookup> {
  try {
    const tickets = await r.executor.listOwn({ databaseName: r.name, ownerId: r.ownerId });
    return { inFlight: tickets.filter((t) => t.id && !skip.has(t.id) && isTicketInFlight(t)) };
  } catch (err) {
    if (answersSignedOut(err)) {
      return {
        inFlight: [],
        refusal: refuse('signed-out', {
          message: `The backend did not accept the account credential while this call checked for a provision of "${r.name}" already in progress. Nothing was requested.`,
          hint: r.host.signInHint ?? 'Sign in again, then try again.',
        }),
      };
    }
    if (isTransientProvisionError(err)) {
      return {
        inFlight: [],
        refusal: refuse(transportFailure(errorsOf(err))?.code ?? 'backend-unreachable', {
          message: `Could not check the backend for a provision of "${r.name}" already in progress (${thrownText(err)}). Nothing was requested.`,
          hint: 'Retry once the backend answers.',
          retryable: true,
        }),
      };
    }
    return { inFlight: [], problem: thrownText(err) };
  }
}

const ticketOf = (r: Run, ticket: ProvisionTicket): PendingTicket => ({
  ticketId: ticket.id,
  databaseName: r.name,
  apiEndpoint: r.apiEndpoint,
  userId: r.ownerId,
  attempts: 0,
});

type Prewarm = Promise<{ ok: boolean; out: string }>;

// The packages/app scaffold + install don't need the database, so they run
// while the backend builds it. Best-effort: run_codegen re-runs the same
// idempotent steps. A pending call leaves it running; a retry joins that same
// run rather than starting a second install.
function startPrewarm(r: Run, exec: RunCommand): Prewarm {
  return prewarmAppWorkspaceForHost(r.host, r.cwd, exec).catch((err: unknown) => ({ ok: false, out: thrownText(err) }));
}

// The prewarm runs whether or not a database comes of the call, so a call that
// fails after it started waits for it and says what it left in packages/app.
async function afterPrewarm(outcome: Outcome, prewarm: Prewarm): Promise<Outcome> {
  if (outcome.success || outcome.pending || !outcome.failure || !(await prewarm).ok) return outcome;
  const failure: ToolFailure = {
    ...outcome.failure,
    message: `${outcome.failure.message.replace(/\.?$/, '.')} packages/app is ready for the next attempt.`,
  };
  return { ...outcome, failure, message: failureText(failure), appWorkspacePrepared: true };
}

async function requestAndBind(
  r: Run,
  input: ProvisionInput,
  file: ProjectFile,
  replaced: string | undefined,
  exec: RunCommand,
): Promise<Outcome> {
  const abandoned = abandonedTickets(file);
  const abandon = async (ids: string[]) => {
    for (const id of ids) abandoned.add(id);
    await updateProjectFile(r.cwd, (current) => recordAbandoned(clearPendingTicket(current), ids)).catch(noop);
  };

  // A ticket an earlier call stopped waiting on.
  let current: PendingTicket | undefined;
  let recovered = false;
  const recorded = file.pending;
  if (recorded) {
    if (recorded.apiEndpoint !== r.apiEndpoint || recorded.userId !== r.ownerId) {
      // Requested on another backend or by another account: not ours to follow.
      await updateProjectFile(r.cwd, (current) => archivePendingTicket(current, today())).catch(noop);
    } else if (input.abandonPending) {
      await abandon([recorded.ticketId]);
    } else if (recorded.databaseName !== r.name) {
      return refuse(
        'pending-other',
        {
          message: `A provision of "${recorded.databaseName}" (ticket ${recorded.ticketId}) is still recorded for this project.`,
          hint: `Try again with the name "${recorded.databaseName}" to finish it; another name would start a second database.`,
          calls: [suggest(againTool(r), { database_name: recorded.databaseName }, 'Finish the provision recorded for this project')],
        },
        { ticketId: recorded.ticketId },
      );
    } else {
      current = recorded;
    }
  }

  // No ticket of ours is recorded, but an earlier call may have lost track of
  // one (its record failed to write, or the call was cut off): look it up by
  // name. Only an in-flight one is resumed.
  if (!current) {
    const lookup = await findInFlight(r, abandoned);
    if (lookup.refusal) return lookup.refusal;
    if (lookup.inFlight.length > 0 && input.abandonPending) {
      await abandon(lookup.inFlight.map((t) => t.id));
    } else if (lookup.inFlight.length > 0) {
      current = ticketOf(r, lookup.inFlight[0]);
      recovered = true;
    }
  }

  // Resolve the module set: pinned base preset from node-type-registry, then
  // ordered overlays (host default < project-local provision.json). A bad
  // preset/manifest fails the run rather than provisioning a wrong module set.
  let modules;
  try {
    const layers: ProvisionOverlay[] = [];
    const hostOverlay = await r.host.provisionOverlay?.();
    if (hostOverlay) layers.push(hostOverlay);
    if (input.withSite) layers.push({ add: SITE_HOSTING_MODULES });
    const projectOverlay = await loadProvisionManifest(r.cwd);
    if (projectOverlay) layers.push(projectOverlay);
    modules = resolveProvisionModules(layers);
  } catch (err) {
    return refuse('failed', { message: `Cannot resolve provision modules: ${thrownText(err)}` });
  }

  const prewarm = startPrewarm(r, exec);
  return afterPrewarm(await sendRequest(r, { current, recovered, abandoned, modules, replaced }, prewarm), prewarm);
}

type Request = {
  current: PendingTicket | undefined;
  recovered: boolean;
  abandoned: Set<string>;
  modules: ReturnType<typeof resolveProvisionModules>;
  replaced: string | undefined;
};

async function sendRequest(r: Run, request: Request, prewarm: Prewarm): Promise<Outcome> {
  let { current, recovered } = request;
  const { abandoned, modules, replaced } = request;
  // requestDatabase claims a warm-pool database when the module set matches a
  // cataloged preset and cold-provisions otherwise; the ticket is polled on the
  // modules endpoint until the database AND its owner bootstrap complete.
  const ticketFor = (ticketId: string): PendingTicket => ({
    ticketId,
    databaseName: r.name,
    apiEndpoint: r.apiEndpoint,
    userId: r.ownerId,
    attempts: (current?.ticketId === ticketId ? current.attempts : 0) + 1,
  });
  const lost = new Set<string>();
  const refused = new Set<string>();
  let provisioned: { databaseId: string; ticketId: string; resumed?: true };
  for (;;) {
    try {
      provisioned = await requestDatabaseProvision({
        apiEndpoint: r.apiEndpoint,
        modulesEndpoint: r.modulesEndpoint,
        bearer: r.bearer,
        databaseName: r.name,
        domain: provisionDomain(r.apiEndpoint),
        request: selectProvisionRequest(modules),
        executor: r.executor,
        // Past the attempt cap one read says whether it finished; no more waiting.
        pollDeadlineMs:
          current && current.attempts >= MAX_PENDING_ATTEMPTS ? 0 : pollDeadline(r.host.provisionPollDeadlineMs),
        resumeTicketId: current?.ticketId,
        onStage: (stage) => r.host.provisionProgress?.(r.name, stage),
      });
      break;
    } catch (err) {
      if (err instanceof ProvisionPendingError) {
        return pendingResult(r, ticketFor(err.ticketId), err.message, recovered);
      }
      if (err instanceof ProvisionSignedOutError) return signedOutWaiting(r, ticketFor(err.ticketId), err.message);
      if (err instanceof ProvisionTicketLostError) {
        // The ticket can't be read back, which doesn't mean the provision
        // stopped. Follow another in-flight one of this name, or stop without
        // requesting anything.
        lost.add(err.ticketId);
        const lookup = await findInFlight(r, new Set([...abandoned, ...lost]));
        if (lookup.refusal) return lookup.refusal;
        if (lookup.inFlight.length > 0) {
          current = ticketOf(r, lookup.inFlight[0]);
          recovered = true;
          continue;
        }
        await updateProjectFile(r.cwd, clearPendingTicket).catch(noop);
        const checked = lookup.problem
          ? `the backend couldn't be asked for another one (${lookup.problem})`
          : 'no other provision of that name is in progress';
        return refuse(
          'ticket-lost',
          {
            message: `The provision of "${r.name}" (ticket ${err.ticketId}) can no longer be found on this backend, and ${checked}.`,
            hint: 'Nothing was created, and the record is cleared, so trying again requests a new database.',
            calls: [again(r, 'Request the database again')],
          },
          { ticketId: err.ticketId },
        );
      }
      // The name is in use, and the database that holds it may be one this account requested earlier that the
      // backend is still making (a run it took up again after a failure): that one is followed, not reported taken.
      if (isNameTaken(err)) {
        if (err instanceof ProvisionJobError) refused.add(err.ticketId);
        if (current) refused.add(current.ticketId);
        const lookup = await findInFlight(r, new Set([...abandoned, ...lost, ...refused]));
        if (lookup.inFlight.length > 0) {
          current = ticketOf(r, lookup.inFlight[0]);
          recovered = true;
          continue;
        }
      }
      // A definitive failure ends the recorded request, so forget it.
      if (current) await updateProjectFile(r.cwd, clearPendingTicket).catch(noop);
      return requestFailure(r, err, refused);
    }
  }

  return bindDatabase(
    r,
    {
      databaseId: provisioned.databaseId,
      ticket: ticketFor(provisioned.ticketId),
      resumed: provisioned.resumed === true,
      recovered,
      replaced,
    },
    prewarm,
  );
}

// The provision is still running: record its ticket so the next call with the
// same name resumes it. Past MAX_PENDING_ATTEMPTS the ticket stays recorded
// and the call fails `provision-stuck`: nothing new is requested while it is
// in flight, until the host abandons it.
async function pendingResult(r: Run, ticket: PendingTicket, reason: string, recovered: boolean): Promise<Outcome> {
  const { ticketId } = ticket;
  let recordedOk = true;
  try {
    await updateProjectFile(r.cwd, (current) => recordPendingTicket(current, ticket));
  } catch {
    recordedOk = false;
  }
  if (ticket.attempts > MAX_PENDING_ATTEMPTS) {
    return refuse(
      'provision-stuck',
      {
        message: `Database "${r.name}" is still not ready after ${MAX_PENDING_ATTEMPTS} waits: ${reason}. Its request (ticket ${ticketId}) stays recorded, and no other database is requested while it is in progress.`,
        hint: `It may still finish: check the state of the database, and try again later with the same name, "${r.name}", to pick it up once it is ready. If it stays this way, contact support and give them the ticket.`,
      },
      { ticketId },
    );
  }
  const waiting = `try again with the same name, "${r.name}", to keep waiting on it`;
  const message = recordedOk
    ? `Database "${r.name}" is still provisioning (${reason}). The request is recorded in ${PROJECT_FILE}; ${waiting}. Don't change the name: that starts a second database.`
    : `Database "${r.name}" is still provisioning (${reason}). Recording its ticket in ${PROJECT_FILE} failed, but the backend still has it: ${waiting}. Don't change the name: that starts a second database.`;
  return {
    success: false,
    message,
    pending: true,
    ticketId,
    ...(recovered ? { recovered: true } : {}),
    // No details code: a pending call has not failed, it has not finished.
    failure: {
      code: 'provision-pending',
      message,
      retryable: true,
      calls: [again(r, 'Keep waiting on the recorded request')],
    },
  };
}

/** The public code of a refusal: from the request's GraphQL answer, or from a failed provisioning ticket. */
function refusalCode(err: unknown): string | undefined {
  if (err instanceof ProvisionJobError) {
    return err.step === 'provisioning' ? ticketRefusalCode(err.ticketError) : undefined;
  }
  const errors = (err as { errors?: { extensions?: { code?: unknown; class?: unknown; errorId?: unknown } }[] } | null)?.errors;
  if (!Array.isArray(errors)) return undefined;
  for (const error of errors) {
    const ext = error?.extensions;
    if (ext?.class === 'internal' || ext?.errorId !== undefined) continue;
    if (typeof ext?.code === 'string' && ext.code.length > 0) return ext.code;
  }
  return undefined;
}

const NAME_TAKEN_CODES = new Set(['UNIQUE_VIOLATION', 'DOMAIN_ALREADY_CLAIMED']);

const isNameTaken = (err: unknown): boolean =>
  NAME_TAKEN_CODES.has(refusalCode(err) ?? '') ||
  (err instanceof ProvisionJobError && err.step === 'provisioning' && isTicketUniqueViolation(err.ticketError));

const REFUSED = 'Database provisioning was refused';

// The tool of the same call again: a replace from the tool is its own tool.
const againTool = (r: Run): string => (r.mode === 'replace' && r.viaTool ? 'replace_database' : 'provision_database');

const withSiteArg = (r: Run): Record<string, unknown> => (r.withSite ? { with_site: true } : {});

// The same call again, with the same name.
const again = (r: Run, why: string) => suggest(againTool(r), { database_name: r.name, ...withSiteArg(r) }, why);

const anotherName = (r: Run) =>
  suggest(againTool(r), withSiteArg(r), 'Request the database under a name that is free', ['database_name']);

// The backend refused a read of the provision because the sign-in ended. The provision may still be running, so its
// ticket stays recorded, and the next call after a sign-in waits on it instead of requesting another database.
async function signedOutWaiting(r: Run, ticket: PendingTicket, reason: string): Promise<Outcome> {
  const recorded = await updateProjectFile(r.cwd, (current) => recordPendingTicket(current, ticket)).then(() => true, () => false);
  return refuse(
    'signed-out',
    {
      message:
        `The backend did not accept the account credential while it read the provision of "${r.name}" (ticket ${ticket.ticketId}): ${reason}. ` +
        `The database may still be on its way${recorded ? `, and the request stays recorded in ${PROJECT_FILE}` : ''}.`,
      hint: `${r.host.signInHint ?? 'Sign in again.'} Then try again with the same name to keep waiting on it. Don't change the name: that starts a second database.`,
      calls: [again(r, 'Keep waiting on the recorded request once signed in')],
    },
    { ticketId: ticket.ticketId },
  );
}

async function requestFailure(r: Run, err: unknown, refused: ReadonlySet<string> = new Set()): Promise<Outcome> {
  const detail = thrownText(err);
  const errors = err instanceof NoAnswerError ? [unansweredError(err)] : errorsOf(err);
  const transport = transportFailure(errors);
  if (transport) {
    const lost = lostChange(errors);
    const words = lost?.extensions?.code === 'NETWORK'
      ? `The backend did not answer the request for the database "${r.name}" (${lost.message})`
      : `The request for the database "${r.name}" ended in an error (${answerWords(errors)})`;
    return refuse(transport.code, {
      message: lost ? `${words}, so the database may have been requested all the same.` : `Could not request the database "${r.name}": ${transport.detail}. Nothing was requested.`,
      hint: lost
        ? "Try again with the same name: that follows the request if the backend got it, and requests the database if not, so it never makes a second one. Don't change the name: another name starts a second database."
        : transport.hint,
      // The same name finds what an earlier request made, so the same call is safe to retry.
      retryable: true,
      calls: [again(r, lost ? 'Follow the request the backend may have got, or request the database if it never arrived' : 'Request the database again')],
    });
  }
  if (answersSignedOut(err)) {
    return refuse('signed-out', {
      message: `${REFUSED}${refusalCode(err) ? ` (${refusalCode(err)})` : ''}: the backend did not accept the account credential.`,
      hint: r.host.signInHint ?? 'Sign in again, then try again.',
    });
  }
  switch (refusalCode(err)) {
  case 'BILLING_PLAN_REQUIRED':
    return refuse('plan-required', {
      message: `${REFUSED} (BILLING_PLAN_REQUIRED): this account has no active plan, and this backend requires one before it creates a database.`,
      hint: 'Choose a plan for this account under Billing → Plans in the Constructive dashboard, then try again.',
      calls: [again(r, 'Request the database again once the account has a plan')],
    });
  case 'LIMIT_REACHED':
    return refuse('limit-reached', {
      message: `${REFUSED} (LIMIT_REACHED): this account has as many databases as its plan allows.`,
      hint: 'Delete a database this account no longer needs, or choose a plan that allows more under Billing → Plans in the Constructive dashboard, then try again.',
      calls: [again(r, 'Request the database again once the account has room for it')],
    });
  case 'BILLING_QUOTA_EXCEEDED':
    return refuse('limit-reached', {
      message: `${REFUSED} (BILLING_QUOTA_EXCEEDED): this account has used up the allowance of its plan.`,
      hint: 'Choose a plan with a larger allowance under Billing → Plans in the Constructive dashboard, or wait for the allowance to renew, then try again.',
      calls: [again(r, 'Request the database again once the allowance allows it')],
    });
  case 'SUBDOMAIN_LABEL_RESERVED':
    return refuse('invalid-input', {
      message: `${REFUSED} (SUBDOMAIN_LABEL_RESERVED): the database name "${r.name}" is a reserved subdomain label on this backend.`,
      hint: 'Try again with another database name.',
      calls: [anotherName(r)],
    });
  default:
    break;
  }
  if (!isNameTaken(err)) {
    // The backend stopped running it again, or may yet make it: the same name finds out which.
    const retried = err instanceof ProvisionJobError && err.step === 'provisioning';
    return refuse('failed', {
      message: `Database provisioning failed: ${detail}.`,
      ...(retried
        ? {
          hint: "Try again with the same name: that requests the database again, and finds it if the backend made it after all. Don't change the name: another name starts a second database.",
          calls: [again(r, 'Request the database again, or find it if the backend made it after all')],
        }
        : {}),
    });
  }
  const { heldBy, earlier } = await ownRequests(r, refused);
  if (heldBy) {
    const when = heldBy.createdAt ? `, requested ${heldBy.createdAt}` : '';
    return refuse(
      'name-taken',
      {
        message: `Database provisioning failed: ${detail}. The name "${r.name}" belongs to a database this account provisioned earlier (ID ${heldBy.databaseId}${when}) that this project isn't bound to, so no second one was made and it was not bound.`,
        hint: 'Bind this project to that database to use it. Try again with another database name only to make a new one.',
        context: { heldBy: { databaseId: heldBy.databaseId, databaseName: r.name } },
        calls: [anotherName(r)],
      },
      { heldBy },
    );
  }
  if (earlier) {
    return refuse('name-taken', {
      message: `Database provisioning failed: ${detail}. The name "${r.name}" is held on the backend, and this account requested a database of that name earlier that is not ready.`,
      hint: 'If that request was made a short while ago, the backend may still be making the database: try again with the same name in a minute to keep waiting on it or to find it. Try again with another database name only to make a new one.',
      calls: [again(r, 'Find the database requested earlier under this name'), anotherName(r)],
    });
  }
  return refuse('name-taken', {
    message: `Database provisioning failed: ${detail}. The database name is already taken on the backend.`,
    hint: 'Try again with another database name.',
    calls: [anotherName(r)],
  });
}

// How far back a request that did not finish may still be a database on its way, past the window in which its
// ticket is followed: three runs of a slow backend.
const EARLIER_REQUEST_WINDOW_MS = 60 * 60_000;

type OwnRequests = { heldBy?: Details['heldBy']; earlier?: boolean };

// What this account requested under this name before: a completed provision
// whose database still exists under it is reported with name-taken so the
// host can adopt it; failing that, whether any request but the refused ones
// is on the backend, which may be a database still on its way.
async function ownRequests(r: Run, refused: ReadonlySet<string>): Promise<OwnRequests> {
  let tickets: ProvisionTicket[];
  try {
    tickets = await r.executor.listOwn({ databaseName: r.name, ownerId: r.ownerId });
  } catch {
    return {};
  }
  const heldBy = await ownHolder(r, tickets);
  if (heldBy) return { heldBy };
  const now = Date.now();
  const recent = (t: ProvisionTicket): boolean => {
    const at = t.createdAt ? Date.parse(t.createdAt) : NaN;
    return !Number.isFinite(at) || now - at < EARLIER_REQUEST_WINDOW_MS;
  };
  // A request that was refused for good is no database on its way.
  const open = (t: ProvisionTicket): boolean => t.status !== 'completed' && !(t.status === 'failed' && isFinalTicketError(t.errorMessage ?? ''));
  return { earlier: tickets.some((t) => t.id && !refused.has(t.id) && open(t) && recent(t)) };
}

async function ownHolder(r: Run, tickets: ProvisionTicket[]): Promise<Details['heldBy'] | undefined> {
  const done = tickets.find(
    (t) =>
      t.status === 'completed' &&
      (t.bootstrapStatus === 'completed' || t.bootstrapStatus == null) &&
      t.databaseId &&
      !isTicketInFlight(t),
  );
  if (!done) return undefined;
  const probe = await r.probe(done.databaseId);
  if (probe.status !== 'found' && probe.status !== 'suspended') return undefined;
  if (probe.ownerId !== r.ownerId) return undefined;
  if (probe.name && probe.name !== r.name) return undefined;
  return { databaseId: done.databaseId, yours: true, ...(done.createdAt ? { createdAt: done.createdAt } : {}) };
}

// ---- binding ---------------------------------------------------------------

async function saveBinding(
  r: Run,
  databaseId: string,
  ticket?: PendingTicket,
  databaseName = r.name,
  waitForDataPlane?: { recovered: boolean },
): Promise<{ outcome?: Outcome; writeError?: string }> {
  const network = r.endpointNetwork;
  if (!network) {
    return {
      outcome: refuse(
        'binding-not-saved',
        { message: `Database "${r.name}" (ID ${databaseId}) is ready, but no network context is chosen, so its link was not saved and ${PROJECT_FILE} was left unchanged.` },
        { databaseId },
      ),
    };
  }

  // Read the published endpoints before writing the link, so a failed lookup leaves the binding unchanged.
  let api;
  let published: TenantEndpoint[];
  try {
    const targets = await r.executor.databaseEndpoints(databaseId, databaseName);
    api = projectApiEntry(network, databaseId, databaseName, targets);
    published = Object.entries(targets).flatMap(([name, target]) => (target?.endpoint ? [{ name, endpoint: target.endpoint }] : []));
  } catch (err) {
    return {
      outcome: refuse(
        'binding-not-saved',
        {
          message: `Database "${databaseName}" (ID ${databaseId}) is ready, but its published endpoints could not be read, so its link was not saved and ${PROJECT_FILE} was left unchanged: ${thrownText(err)}`,
        },
        { databaseId },
      ),
    };
  }

  // A database is live once every host it publishes answers: a host still being routed fails the first sign-in or
  // request sent to it, so the binding waits for all of them, not only the data API.
  if (waitForDataPlane) {
    try {
      const readiness = await awaitTenantEndpoints(published, {
        deadlineMs: pollDeadline(r.host.dataPlaneDeadlineMs) ?? DATA_PLANE_PROVISION_DEADLINE_MS,
        signal: r.signal,
        onWaiting: () => r.host.provisionProgress?.(r.name, 'routing'),
      });
      if (readiness.status === 'unanswered') {
        return { outcome: await dataPlanePendingResult(r, databaseId, ticket, waitForDataPlane.recovered, readiness.unanswered) };
      }
    } catch (err) {
      if (err instanceof NoAnswerError && err.reason === 'stopped') {
        return { outcome: await dataPlanePendingResult(r, databaseId, ticket, waitForDataPlane.recovered) };
      }
      throw err;
    }
  }

  let projectId = '';
  try {
    await updateProjectFile(r.cwd, (current) => {
      projectId = projectIdForBinding(current);
      return bindProject(current, { projectId });
    });
  } catch (err) {
    return {
      outcome: refuse(
        'binding-write-failed',
        { message: `Database "${r.name}" (ID ${databaseId}) is ready, but writing ${PROJECT_FILE} failed: ${thrownText(err)}. Its link was not saved in the shared project store.` },
        { databaseId },
      ),
      writeError: thrownText(err),
    };
  }

  try {
    upsertProjectApi(r.projectStore, projectId, api, { userId: r.ownerId, name: path.basename(r.cwd) || r.name, cwd: r.cwd });
    return {};
  } catch (err) {
    // Keep the ticket recorded, so the next call resumes it and binds it.
    if (ticket) await updateProjectFile(r.cwd, (current) => recordPendingTicket(current, ticket)).catch(noop);
    return {
      outcome: refuse(
        'binding-not-saved',
        {
          message: `Database "${r.name}" (ID ${databaseId}) is ready, but its link couldn't be saved in the shared project store (${thrownText(err)}). ${PROJECT_FILE} names the project, and no database link is saved for it yet.`,
          ...(ticket
            ? {
              hint: 'Calling again with the same name binds it.',
              calls: [again(r, 'Bind the database that is ready')],
            }
            : {}),
        },
        { databaseId, ...(ticket ? { ticketId: ticket.ticketId } : {}) },
      ),
    };
  }
}

type Bind = {
  databaseId: string;
  ticket?: PendingTicket;
  resumed?: boolean;
  recovered?: boolean;
  replaced?: string;
  adopted?: boolean;
};

async function bindDatabase(r: Run, bind: Bind, prewarm: Prewarm): Promise<Outcome> {
  const { databaseId, ticket } = bind;

  // Bind only a database this account owns. An unreachable backend keeps the
  // ticket for the next call to check again.
  const owner = await r.probe(databaseId);
  if (owner.status === 'unreachable') {
    if (ticket) {
      return pendingResult(r, ticket, `provisioned, but its owner couldn't be confirmed: ${owner.detail}`, bind.recovered);
    }
    return unanswered(owner, `Cannot verify database ${databaseId}: ${owner.detail}.`, 'Retry once the backend answers.');
  }
  const visible = owner.status !== 'missing';
  if (!visible || owner.ownerId !== r.ownerId) {
    if (ticket) await updateProjectFile(r.cwd, clearPendingTicket).catch(noop);
    const why = visible ? "it isn't owned by" : "it isn't visible to";
    if (bind.adopted) {
      return refuse(visible ? 'account-mismatch' : 'db-missing', {
        message: `Database ${databaseId} was not bound: ${why} the signed-in account.`,
      });
    }
    return refuse('failed', {
      message: `Database provisioning returned database ${databaseId}, but ${why} the signed-in account, so it was not bound.`,
      hint: 'Try again to request a new database.',
      calls: [again(r, 'Request a new database')],
    });
  }
  if (bind.adopted && owner.status === 'suspended') {
    return refuse('db-suspended', { message: suspendedText(databaseId, owner) });
  }
  // The entry replaces this project's database on the network in one write, endpoints included. A rebind leaves the
  // old database alone. Wait for the published data API of a new database to start routing before binding it.
  const saved = await saveBinding(r, databaseId, ticket, owner.name || r.name, bind.adopted ? undefined : { recovered: bind.recovered === true });
  if (saved.outcome) return saved.outcome;

  // Settle the concurrent prewarm so the scaffold + install are in place before
  // run_codegen runs. A failure here is non-fatal: run_codegen redoes the work.
  const prewarmed = (await prewarm).ok ? ' packages/app is ready.' : '';
  const notes = [
    bind.resumed ? ' Finished an earlier request.' : '',
    bind.recovered ? ' Found it on the backend by name.' : '',
    prewarmed,
    bind.replaced ? ` The old database keeps its data. Build the schema again here.` : '',
  ].join('');
  const named = `${r.name} (${databaseId.slice(0, 8)})`;
  const message = bind.adopted
    ? `Bound this directory to ${named}. Wrote ${PROJECT_FILE}.${notes}`
    : `Created ${named} and bound this directory to it. Wrote ${PROJECT_FILE}.${notes}`;
  return {
    success: true,
    message,
    databaseId,
    databaseName: r.name,
    ownerId: r.ownerId,
    ...(bind.resumed ? { resumed: true } : {}),
    ...(bind.recovered ? { recovered: true } : {}),
    ...(bind.replaced ? { replaced: bind.replaced } : {}),
  };
}

async function dataPlanePendingResult(
  r: Run,
  databaseId: string,
  ticket: PendingTicket | undefined,
  recovered: boolean,
  unanswered: readonly UnansweredEndpoint[] = [],
): Promise<Outcome> {
  if (ticket) {
    await updateProjectFile(r.cwd, (current) => recordPendingTicket(current, ticket)).catch(noop);
  }
  const silent = unanswered.length
    ? ` Still waiting for ${unanswered.map(({ name, endpoint, detail }) => `${name} at ${endpoint} (${detail})`).join(', ')}.`
    : '';
  const message =
    `Database "${r.name}" (${databaseId.slice(0, 8)}) is created, but its API is not routing yet.${silent} ` +
    `Re-run the same command to keep waiting on it. Don't change the name: that starts a second database.`;
  return {
    success: false,
    message,
    pending: true,
    databaseId,
    databaseName: r.name,
    ownerId: r.ownerId,
    ...(ticket ? { ticketId: ticket.ticketId } : {}),
    ...(recovered ? { recovered: true } : {}),
    failure: {
      code: 'provision-pending',
      message,
      hint: 'Re-run the same command once the API finishes routing.',
      retryable: true,
      ...(r.mode === 'ensure' ? { calls: [again(r, 'Wait for the database API to finish routing')] } : {}),
    },
  };
}
