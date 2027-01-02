// Provision a database through the api endpoint's requestDatabase mutation —
// the pool-aware entry point. The mutation returns a ticket (a
// database_provision_module row) immediately: a warm-pool claim arrives
// 'completed' with the deferred owner bootstrap still pending; a cold request
// arrives 'pending' and is fulfilled asynchronously by the backend's jobs
// worker. The ticket is polled on the MODULES endpoint (the api endpoint has
// no ticket query) until BOTH status and bootstrapStatus are 'completed': pi
// hands credentials to the agent as soon as this resolves, and until owner
// bootstrap completes the new database has zero users, so its per-DB API
// would reject the owner token under RLS. requestDatabase owns the database
// to the JWT user — there is no owner input. The SDK clients send through
// postGraphQL (statusAdapter), which routes per-database subdomains in Node,
// ends each request at its time limit and refuses an answer without its list;
// the polls keep their own schedule.

import { api, modules } from '@constructive-io/sdk';

import { answersSignedOut, type GraphQLError, NoAnswerError, pauseInRun, statusAdapter, thrownText, transportFailure } from '../graphql-http';
import { fetchDatabaseEndpoints } from '../run-codegen/endpoints';
import type { ProvisionModule } from './presets';

/**
 * Exactly one of presetSlug or modules — requestDatabase rejects both/neither
 * (REQUEST_DATABASE_INVALID_INPUT). `selectProvisionRequest` (preset-match.ts)
 * builds this from the resolved module set.
 */
export type ProvisionRequest = { presetSlug: string } | { modules: ProvisionModule[] };

export type ProvisionTicket = {
  id?: string | null;
  status?: string | null;
  bootstrapStatus?: string | null;
  databaseId?: string | null;
  errorMessage?: string | null;
  bootstrapError?: string | null;
  databaseName?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

/**
 * Request, poll and lookup seam, injectable for tests. The default executor
 * drives the SDK clients.
 */
export type ProvisionRequestExecutor = {
  request(input: {
    databaseName: string;
    subdomain: string;
    domain: string;
    request: ProvisionRequest;
  }): Promise<ProvisionTicket>;
  poll(ticketId: string): Promise<ProvisionTicket | null>;
  /** The account's newest tickets for a database name, newest first. */
  listOwn(filter: { databaseName: string; ownerId: string }): Promise<ProvisionTicket[]>;
};

/**
 * Where a provision waits: requested and not started, being created, created with its owner being set up, or set up
 * with its published hosts not answering yet.
 */
export type ProvisionStage = 'queued' | 'provisioning' | 'owner-setup' | 'routing';

function stageOf(ticket: ProvisionTicket): ProvisionStage {
  if (ticket.status === 'completed') return 'owner-setup';
  // A failed ticket that is still followed is between two runs of the backend.
  return ticket.status === 'in_progress' || ticket.status === 'failed' ? 'provisioning' : 'queued';
}

export const POLL_INTERVAL_MS = 2_000;
/** Stays under desktop's 5-minute per-tool timeout. */
export const POLL_DEADLINE_MS = 240_000;
/**
 * Consecutive unreadable polls tolerated before giving up. Provisioning keeps
 * running server-side, so a dropped request or a momentary 502 must not abort
 * a creation that is about to succeed.
 */
export const MAX_CONSECUTIVE_POLL_FAILURES = 3;
/**
 * How long after a run of a ticket failed the ticket is still read as on its
 * way. The backend stamps a ticket failed after each run that fails and then
 * starts the next run, and the ticket keeps reading 'failed' for the whole of
 * that run: it goes to 'completed' in one step, or is stamped failed again.
 * A run took five to ten minutes on a loaded backend.
 */
export const FAILED_TICKET_RETRY_WINDOW_MS = 15 * 60_000;

// A failed ticket stores the job's error text, not a GraphQL error, so the
// code a refusal raised and PostgreSQL's own unique-violation text are the
// only signals it has.
const TICKET_CODE_RE = /^(?:\[[^\]]*\]\s*)?([A-Z][A-Z0-9_]+)\b/;
const TICKET_UNIQUE_RE = /duplicate key value violates unique constraint/;

/** The public code a provisioning run stored on its failed ticket, when the request itself was refused. */
export const ticketRefusalCode = (ticketError: string): string | undefined => TICKET_CODE_RE.exec(ticketError)?.[1];

/** Whether a failed ticket's text says a value that must be unique is in use: the name, most often. */
export const isTicketUniqueViolation = (ticketError: string): boolean => TICKET_UNIQUE_RE.test(ticketError);

/** A refusal the request earned, or a name that is in use, fails every further run the same way. */
export const isFinalTicketError = (ticketError: string): boolean =>
  ticketRefusalCode(ticketError) !== undefined || isTicketUniqueViolation(ticketError);

/** A wait in words: seconds up to a minute and a half, whole minutes past that. */
export function waitText(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 90) return `${seconds}s`;
  return `${Math.round(seconds / 60)} minutes`;
}

/**
 * The provision is still running server-side, but this call stopped waiting:
 * the deadline passed, or the backend couldn't be reached. A caller should keep
 * `ticketId` and pass it back as `resumeTicketId`, because requesting the same
 * name again starts a second provision rather than resuming this one.
 */
export class ProvisionPendingError extends Error {
  constructor(
    message: string,
    readonly ticketId: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ProvisionPendingError';
  }
}

/**
 * The recorded ticket can't be read back: it is gone, or this account can't
 * see it. Nothing says the provision stopped, so a caller must not request
 * the same database again on this alone.
 */
/** A ticket read the backend refused because the sign-in has ended: the provision may still be running. */
export class ProvisionSignedOutError extends Error {
  constructor(
    message: string,
    readonly ticketId: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ProvisionSignedOutError';
  }
}

export class ProvisionTicketLostError extends Error {
  constructor(
    message: string,
    readonly ticketId: string,
  ) {
    super(message);
    this.name = 'ProvisionTicketLostError';
  }
}

/**
 * The provision ticket failed. `ticketError` is the text the backend's job
 * stored on the ticket, a column rather than a GraphQL error, so it carries no
 * extensions: a refusal the job raised reads as its code ("[run]
 * BILLING_PLAN_REQUIRED", or "LIMIT_REACHED"), anything else as the job's own
 * text, which is for decisions only. The message names the ticket instead,
 * which the backend operator can look up.
 */
export class ProvisionJobError extends Error {
  constructor(
    readonly ticketError: string,
    readonly step: 'provisioning' | 'owner bootstrap',
    readonly ticketId: string,
  ) {
    super(`the backend's ${step} job failed (ticket ${ticketId})`);
    this.name = 'ProvisionJobError';
  }
}

const TICKET_SELECT = {
  id: true,
  status: true,
  bootstrapStatus: true,
  databaseId: true,
  errorMessage: true,
  bootstrapError: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** How many of an account's tickets for one name a lookup reads. */
const LIST_OWN_LIMIT = 20;

type RequestDatabaseInput = Parameters<
  ReturnType<typeof api.createClient>['mutation']['requestDatabase']
>[0]['input'];

export function createProvisionExecutor(args: {
  apiEndpoint: string;
  modulesEndpoint: string;
  bearer: string;
}): ProvisionRequestExecutor & { databaseEndpoints(databaseId: string, databaseName: string): ReturnType<typeof fetchDatabaseEndpoints> } {
  const headers = { Authorization: `Bearer ${args.bearer}` };
  const apiClient = api.createClient({ adapter: statusAdapter(args.apiEndpoint, headers) });
  const modulesClient = modules.createClient({ adapter: statusAdapter(args.modulesEndpoint, headers) });
  return {
    databaseEndpoints: (databaseId, databaseName) => fetchDatabaseEndpoints(apiClient, databaseId, databaseName),
    async request(input) {
      const requestInput: RequestDatabaseInput = {
        databaseName: input.databaseName,
        subdomain: input.subdomain,
        domain: input.domain,
        ...('presetSlug' in input.request
          ? { presetSlug: input.request.presetSlug }
          : { modules: input.request.modules as unknown as RequestDatabaseInput['modules'] }),
      };
      const result = await apiClient.mutation
        .requestDatabase({ input: requestInput }, { select: { result: { select: TICKET_SELECT } } })
        .unwrap();
      const ticket = result.requestDatabase?.result;
      if (!ticket) throw new Error('requestDatabase returned no provision ticket.');
      return ticket;
    },
    async poll(ticketId) {
      const result = await modulesClient.databaseProvisionModule
        .findOne({ id: ticketId, select: TICKET_SELECT })
        .unwrap();
      return result.databaseProvisionModule ?? null;
    },
    async listOwn({ databaseName, ownerId }) {
      const result = await modulesClient.databaseProvisionModule
        .findMany({
          select: { ...TICKET_SELECT, databaseName: true },
          where: { databaseName: { equalTo: databaseName }, ownerId: { equalTo: ownerId } },
          orderBy: ['CREATED_AT_DESC'],
          first: LIST_OWN_LIMIT,
        })
        .unwrap();
      return (result.databaseProvisionModules?.nodes ?? []).filter((ticket) => Boolean(ticket));
    },
  };
}

/**
 * A failed ticket the backend may be running again: its error is one another
 * run can get past, and the run that failed ended inside the retry window.
 * A ticket that does not say when it was stamped has simply failed.
 */
export function isTicketRetrying(ticket: ProvisionTicket, now = Date.now()): boolean {
  if (ticket.status !== 'failed' || isFinalTicketError(ticket.errorMessage ?? '')) return false;
  const stamped = ticket.updatedAt ? Date.parse(ticket.updatedAt) : NaN;
  return Number.isFinite(stamped) && now - stamped < FAILED_TICKET_RETRY_WINDOW_MS;
}

/** A ticket whose provision or owner bootstrap is still running, or may be running again after a run that failed. */
export function isTicketInFlight(ticket: ProvisionTicket): boolean {
  if (ticket.status === 'pending' || ticket.status === 'in_progress') return true;
  if (isTicketRetrying(ticket)) return true;
  return ticket.status === 'completed' && (ticket.bootstrapStatus === 'pending' || ticket.bootstrapStatus === 'in_progress');
}

const NETWORK_ERROR_RE =
  /fetch failed|network|socket hang up|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|aborted|timed? ?out/i;

/**
 * Whether an error reading or requesting a ticket says only that the backend
 * couldn't be reached or failed: a network error thrown before any response,
 * or errors the transport reads as no answer, a 429, a 5xx or an answer
 * without its data (transportFailure). Any other GraphQL error (validation,
 * permission, an expired or rejected token) is an answer, so the ticket can't
 * be followed any further.
 */
export function isTransientProvisionError(err: unknown): boolean {
  const errors = (err as { errors?: GraphQLError[] } | null)?.errors;
  if (Array.isArray(errors)) return transportFailure(errors) !== undefined;
  if (!(err instanceof Error)) return false;
  const code = (err.cause as { code?: unknown } | undefined)?.code;
  return NETWORK_ERROR_RE.test(`${err.message} ${typeof code === 'string' ? code : ''}`);
}

// The run was stopped: the provision goes on without this call, so its ticket stays the one to follow.
const isStop = (err: unknown): boolean => err instanceof NoAnswerError && err.reason === 'stopped';

// How long the database has been on its way: since the backend took the request when the ticket says when that was,
// else for as long as this call waited. A call with no time to wait only read the ticket, so it names no wait.
function waitedText(ticket: ProvisionTicket, started: number, deadlineMs: number): string {
  const requested = ticket.createdAt ? Date.parse(ticket.createdAt) : NaN;
  const now = Date.now();
  if (Number.isFinite(requested) && requested <= now) return `, ${waitText(now - requested)} after it was requested`;
  return deadlineMs > 0 ? ` after ${waitText(now - started)} of waiting` : '';
}

/**
 * Request a database and resolve only when it is fully usable: ticket
 * `status` AND `bootstrapStatus` both 'completed'. The ticket the mutation
 * returns is checked before the first sleep, so a warm claim with bootstrap
 * already done never waits. `status: 'failed'` surfaces `errorMessage`;
 * `bootstrapStatus: 'failed'` surfaces `bootstrapError`. Stopping short of
 * either outcome throws `ProvisionPendingError`.
 *
 * With `resumeTicketId` the ticket of an earlier call is polled instead of
 * requesting again, and `resumed` is true. A ticket that reads back empty
 * throws `ProvisionTicketLostError`, never a new request: the provision may
 * still be running where this account can't see it.
 */
export async function requestDatabaseProvision(args: {
  apiEndpoint: string;
  modulesEndpoint: string;
  bearer: string;
  databaseName: string;
  domain: string;
  request: ProvisionRequest;
  executor?: ProvisionRequestExecutor;
  pollIntervalMs?: number;
  pollDeadlineMs?: number;
  resumeTicketId?: string;
  /** Told once for each stage the call waits in, before its first wait there. */
  onStage?: (stage: ProvisionStage) => void;
}): Promise<{ databaseId: string; ticketId: string; resumed?: true }> {
  const executor =
    args.executor ??
    createProvisionExecutor({
      apiEndpoint: args.apiEndpoint,
      modulesEndpoint: args.modulesEndpoint,
      bearer: args.bearer,
    });
  const intervalMs = args.pollIntervalMs ?? POLL_INTERVAL_MS;
  const deadlineMs = args.pollDeadlineMs ?? POLL_DEADLINE_MS;

  // A backend that can't be reached leaves the old ticket pending rather than
  // falling back to a new request, which would start a duplicate provision.
  // Any other error is final for that ticket.
  let resumedTicket: ProvisionTicket | null = null;
  if (args.resumeTicketId) {
    try {
      resumedTicket = await executor.poll(args.resumeTicketId);
    } catch (err) {
      if (isTransientProvisionError(err) || isStop(err)) {
        throw new ProvisionPendingError(thrownText(err), args.resumeTicketId, { cause: err });
      }
      if (answersSignedOut(err)) throw new ProvisionSignedOutError(thrownText(err), args.resumeTicketId, { cause: err });
      throw new Error(`provision ticket ${args.resumeTicketId} could not be read: ${thrownText(err)}`, {
        cause: err,
      });
    }
    if (!resumedTicket) {
      throw new ProvisionTicketLostError(
        `provision ticket ${args.resumeTicketId} could not be found on this backend.`,
        args.resumeTicketId,
      );
    }
  }
  let ticket =
    resumedTicket ??
    (await executor.request({
      databaseName: args.databaseName,
      subdomain: args.databaseName,
      domain: args.domain,
      request: args.request,
    }));
  const ticketId = resumedTicket ? (ticket.id ?? args.resumeTicketId!) : ticket.id;
  if (!ticketId) throw new Error('requestDatabase returned a provision ticket without an id.');
  const resumed = resumedTicket ? ({ resumed: true } as const) : {};

  const started = Date.now();
  const deadline = started + deadlineMs;
  let failures = 0;
  let told: ProvisionStage | undefined;
  for (;;) {
    // A ticket whose run just failed is one the backend may be running again: it is followed like a running one.
    if (ticket.status === 'failed' && !isTicketRetrying(ticket)) {
      throw new ProvisionJobError(ticket.errorMessage ?? '', 'provisioning', ticketId);
    }
    if (ticket.bootstrapStatus === 'failed') {
      throw new ProvisionJobError(ticket.bootstrapError ?? '', 'owner bootstrap', ticketId);
    }
    if (ticket.status === 'completed' && ticket.bootstrapStatus === 'completed') {
      if (!ticket.databaseId) throw new Error('provisioning completed but returned no databaseId.');
      return { databaseId: ticket.databaseId, ticketId, ...resumed };
    }
    if (Date.now() >= deadline) {
      throw new ProvisionPendingError(
        `the backend has not finished it${waitedText(ticket, started, deadlineMs)} (status: ${
          ticket.status === 'failed' ? 'a run of it failed, and the backend may be running it again' : (ticket.status ?? 'unknown')
        }, bootstrapStatus: ${
          ticket.bootstrapStatus ?? 'unknown'
        })`,
        ticketId,
      );
    }
    const stage = stageOf(ticket);
    if (stage !== told) {
      told = stage;
      args.onStage?.(stage);
    }

    if (await pauseInRun(intervalMs)) throw new ProvisionPendingError('the run was stopped', ticketId);

    // A poll that can't reach the backend (network blip, 502) or comes back
    // empty is retried a few times rather than failing a provision that is
    // still running. Past that, an unreachable backend leaves the ticket
    // pending; an empty answer, or any error that is an answer, is final.
    let polled: ProvisionTicket | null;
    try {
      polled = await executor.poll(ticketId);
    } catch (err) {
      if (isStop(err)) throw new ProvisionPendingError(thrownText(err), ticketId, { cause: err });
      if (answersSignedOut(err)) throw new ProvisionSignedOutError(thrownText(err), ticketId, { cause: err });
      if (!isTransientProvisionError(err)) {
        throw new Error(`provision ticket ${ticketId} could not be read: ${thrownText(err)}`, {
          cause: err,
        });
      }
      if (++failures > MAX_CONSECUTIVE_POLL_FAILURES) {
        throw new ProvisionPendingError(thrownText(err), ticketId, { cause: err });
      }
      continue;
    }
    if (!polled) {
      if (++failures > MAX_CONSECUTIVE_POLL_FAILURES) {
        throw new ProvisionTicketLostError(`provision ticket ${ticketId} could not be read back.`, ticketId);
      }
      continue;
    }
    failures = 0;
    ticket = polled;
  }
}
