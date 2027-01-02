import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { backendRequest, NoAnswerError, withRequestSignal } from '../src/graphql-http';
import {
  createProvisionExecutor,
  isTransientProvisionError,
  ProvisionJobError,
  ProvisionPendingError,
  type ProvisionRequestExecutor,
  ProvisionSignedOutError,
  type ProvisionStage,
  type ProvisionTicket,
  ProvisionTicketLostError,
  requestDatabaseProvision,
  waitText,
} from '../src/provision-database/request-database';

// What the SDK throws: an HTTP status from the adapter, a GraphQL error, or a
// fetch that never got a response.
const httpError = (status: number) =>
  Object.assign(new Error(`GraphQL Error: HTTP ${status}`), {
    errors: [{ message: `HTTP ${status}` }],
  });
const graphqlError = (message: string) =>
  Object.assign(new Error(`GraphQL Error: ${message}`), { errors: [{ message }] });
const networkError = () => new TypeError('fetch failed');
// The latest server answers HTTP 200 and puts the status inside the error.
const limited = () =>
  Object.assign(new Error('GraphQL Error: Too many requests are in flight for this API. Please retry in a moment.'), {
    errors: [
      {
        message: 'Too many requests are in flight for this API. Please retry in a moment.',
        extensions: { code: 'CONCURRENCY_LIMIT_REACHED', class: 'public', http: 429 },
      },
    ],
  });

function ticket(overrides: Partial<ProvisionTicket> = {}): ProvisionTicket {
  return {
    id: 'ticket-1',
    status: 'pending',
    bootstrapStatus: 'pending',
    databaseId: null,
    errorMessage: null,
    bootstrapError: null,
    ...overrides,
  };
}

const done = ticket({ status: 'completed', bootstrapStatus: 'completed', databaseId: 'db-id' });

function run(args: {
  initial: ProvisionTicket;
  polls?: (ProvisionTicket | null | Error)[];
  deadlineMs?: number;
  resumeTicketId?: string;
  failedGraceMs?: number;
  pollIntervalMs?: number;
  onStage?: (stage: ProvisionStage) => void;
}) {
  const polls = [...(args.polls ?? [])];
  const pollCalls: string[] = [];
  const request = jest.fn(async () => args.initial);
  const executor: ProvisionRequestExecutor = {
    request,
    poll: async (ticketId) => {
      pollCalls.push(ticketId);
      const next = polls.shift();
      if (next === undefined) throw new Error('unexpected extra poll');
      if (next instanceof Error) throw next;
      return next;
    },
    listOwn: async () => [],
  };
  const promise = requestDatabaseProvision({
    apiEndpoint: 'http://api.test/graphql',
    modulesEndpoint: 'http://modules.test/graphql',
    bearer: 'bearer-token',
    databaseName: 'my_app',
    domain: 'localhost',
    request: { presetSlug: 'b2b:storage' },
    executor,
    pollIntervalMs: args.pollIntervalMs ?? 0,
    pollDeadlineMs: args.deadlineMs ?? 5_000,
    resumeTicketId: args.resumeTicketId,
    // A failed ticket is final at once unless a test follows it through the backend's next run.
    failedGraceMs: args.failedGraceMs ?? 0,
    onStage: args.onStage,
  });
  return { promise, request, pollCalls };
}

describe('requestDatabaseProvision', () => {
  const stop = () => new NoAnswerError('stopped', 'the request was stopped', true, false);

  it.each([
    ['a poll after the request', { initial: ticket(), polls: [stop()] }],
    ['the first read of a recorded ticket', { initial: ticket(), polls: [stop()], resumeTicketId: 'ticket-1' }],
  ])('leaves the provision pending when the run is stopped during %s', async (_case, args) => {
    const { promise } = run(args);

    await expect(promise).rejects.toEqual(expect.objectContaining({ constructor: ProvisionPendingError, ticketId: 'ticket-1' }));
  });

  it('stops waiting between polls at once when the run is stopped, and leaves the provision pending', async () => {
    const stopRun = new AbortController();
    const poll = jest.fn(async () => ticket());
    const started = Date.now();
    const promise = withRequestSignal(stopRun.signal, () =>
      requestDatabaseProvision({
        apiEndpoint: 'http://api.test/graphql',
        modulesEndpoint: 'http://modules.test/graphql',
        bearer: 'bearer-token',
        databaseName: 'my_app',
        domain: 'localhost',
        request: { presetSlug: 'b2b:storage' },
        executor: { request: async () => ticket(), poll, listOwn: async () => [] },
        pollIntervalMs: 10_000,
      }),
    );
    setTimeout(() => stopRun.abort(), 50);

    await expect(promise).rejects.toEqual(expect.objectContaining({ constructor: ProvisionPendingError, ticketId: 'ticket-1' }));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(poll).not.toHaveBeenCalled();
  });

  it.each([
    ['UNAUTHENTICATED', Object.assign(new Error('GraphQL Error: Unauthenticated.'), { errors: [{ message: 'Unauthenticated.', extensions: { code: 'UNAUTHENTICATED' } }] })],
    ['an HTTP 401', httpError(401)],
  ])('stops with the ticket when the backend refuses a poll with %s, after the request passed', async (_case, refused) => {
    const { promise, request, pollCalls } = run({ initial: ticket(), polls: [refused] });

    await expect(promise).rejects.toEqual(expect.objectContaining({ constructor: ProvisionSignedOutError, ticketId: 'ticket-1' }));
    expect(request).toHaveBeenCalledTimes(1);
    expect(pollCalls).toEqual(['ticket-1']);
  });

  it('sends databaseName, subdomain (= databaseName), domain, and the request branch', async () => {
    const { promise, request } = run({ initial: done });
    await promise;
    expect(request).toHaveBeenCalledWith({
      databaseName: 'my_app',
      subdomain: 'my_app',
      domain: 'localhost',
      request: { presetSlug: 'b2b:storage' },
    });
  });

  it('tells each stage it waits in once, as the ticket moves: queued, provisioning, then the owner setup', async () => {
    const stages: ProvisionStage[] = [];
    const { promise } = run({
      initial: ticket(),
      polls: [ticket(), ticket({ status: 'in_progress' }), ticket({ status: 'in_progress' }), ticket({ status: 'completed', bootstrapStatus: 'in_progress', databaseId: 'db-id' }), done],
      onStage: (stage) => stages.push(stage),
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(stages).toEqual(['queued', 'provisioning', 'owner-setup']);
  });

  it('tells no stage when the first ticket is done, so nothing waits', async () => {
    const stages: ProvisionStage[] = [];
    await run({ initial: done, onStage: (stage) => stages.push(stage) }).promise;
    expect(stages).toEqual([]);
  });

  it('resolves a fully completed ticket without ever polling', async () => {
    const { promise, pollCalls } = run({ initial: done });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(pollCalls).toEqual([]);
  });

  it('waits for the deferred bootstrap on a warm claim (completed + bootstrap pending)', async () => {
    const { promise, pollCalls } = run({
      initial: ticket({ status: 'completed', databaseId: 'db-id' }),
      polls: [done],
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(pollCalls).toEqual(['ticket-1']);
  });

  it('polls a cold ticket through pending → in_progress → completed → bootstrap completed', async () => {
    const { promise, pollCalls } = run({
      initial: ticket(),
      polls: [
        ticket({ status: 'in_progress' }),
        ticket({ status: 'completed', databaseId: 'db-id' }),
        done,
      ],
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(pollCalls).toHaveLength(3);
  });

  // The text a job stores on its ticket is the server's own; the ticket id is what the backend operator looks up.
  it('names the ticket, not the text its job stored, when the ticket fails before the first poll', async () => {
    const { promise, pollCalls } = run({
      initial: ticket({ status: 'failed', errorMessage: 'database "my_app" already exists' }),
    });
    await expect(promise).rejects.toThrow(new Error("the backend's provisioning job failed (ticket ticket-1)"));
    expect(pollCalls).toEqual([]);
  });

  it('names the ticket when a polled ticket fails', async () => {
    const { promise } = run({
      initial: ticket(),
      polls: [ticket({ status: 'failed', errorMessage: 'provision job crashed' })],
    });
    await expect(promise).rejects.toThrow(new Error("the backend's provisioning job failed (ticket ticket-1)"));
  });

  it('names the ticket when the owner bootstrap fails', async () => {
    const { promise } = run({
      initial: ticket({ status: 'completed', databaseId: 'db-id' }),
      polls: [
        ticket({
          status: 'completed',
          databaseId: 'db-id',
          bootstrapStatus: 'failed',
          bootstrapError: 'owner copy failed',
        }),
      ],
    });
    await expect(promise).rejects.toThrow(new Error("the backend's owner bootstrap job failed (ticket ticket-1)"));
  });

  it('rejects a completed ticket without a databaseId', async () => {
    const { promise } = run({
      initial: ticket({ status: 'completed', bootstrapStatus: 'completed' }),
    });
    await expect(promise).rejects.toThrow(/no databaseId/);
  });

  it('rejects a ticket without an id', async () => {
    const { promise } = run({ initial: ticket({ id: null }) });
    await expect(promise).rejects.toThrow(/without an id/);
  });

  it('tolerates three consecutive failed polls, then continues', async () => {
    const { promise } = run({
      initial: ticket(),
      polls: [httpError(502), null, networkError(), done],
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
  });

  it('tolerates a poll refused with a 429 inside the error', async () => {
    const { promise } = run({ initial: ticket(), polls: [limited(), done] });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
  });

  it('leaves the ticket pending after the fourth consecutive unreachable poll', async () => {
    const { promise, pollCalls } = run({
      initial: ticket(),
      polls: [httpError(502), httpError(502), networkError(), httpError(503)],
    });
    await expect(promise).rejects.toBeInstanceOf(ProvisionPendingError);
    await expect(promise).rejects.toMatchObject({ ticketId: 'ticket-1' });
    expect(pollCalls).toHaveLength(4);
  });

  it('fails at once when a poll gets a GraphQL error, without calling it pending', async () => {
    const { promise, pollCalls } = run({ initial: ticket(), polls: [graphqlError('permission denied for table database_provision_module')] });
    await expect(promise).rejects.toThrow(/could not be read/);
    await expect(promise).rejects.not.toBeInstanceOf(ProvisionPendingError);
    expect(pollCalls).toHaveLength(1);
  });

  it('resets the failure budget after a readable poll', async () => {
    const { promise } = run({
      initial: ticket(),
      polls: [
        httpError(502),
        null,
        httpError(502),
        ticket({ status: 'in_progress' }),
        networkError(),
        null,
        httpError(502),
        done,
      ],
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
  });

  it('throws ProvisionTicketLostError for a resumed ticket that reads back empty, never requesting', async () => {
    const { promise, request, pollCalls } = run({ initial: done, polls: [null], resumeTicketId: 'ticket-9' });

    await expect(promise).rejects.toBeInstanceOf(ProvisionTicketLostError);
    await expect(promise).rejects.toMatchObject({ ticketId: 'ticket-9' });
    expect(pollCalls).toEqual(['ticket-9']);
    expect(request).not.toHaveBeenCalled();
  });

  it('leaves a ticket that never completes pending, with no wait to name when the call had no time to wait', async () => {
    const { promise, pollCalls } = run({ initial: ticket(), deadlineMs: 0 });
    const err = await promise.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvisionPendingError);
    expect((err as Error).message).toBe('the backend has not finished it (status: pending, bootstrapStatus: pending)');
    expect((err as Error).message).not.toMatch(/\b0s\b|timed out/);
    expect(pollCalls).toEqual([]);
  });

  it('says how long this call waited when the ticket does not say when it was requested', async () => {
    const { promise } = run({ initial: ticket(), polls: Array.from({ length: 50 }, () => ticket({ status: 'in_progress' })), deadlineMs: 40, pollIntervalMs: 20 });
    await expect(promise).rejects.toThrow(/^the backend has not finished it after 0s of waiting \(status: in_progress, bootstrapStatus: pending\)$/);
  });

  it('says how long ago the database was requested, not how long the last read took', async () => {
    const createdAt = new Date(Date.now() - 23 * 60_000).toISOString();
    const { promise } = run({ initial: ticket({ status: 'in_progress', createdAt }), deadlineMs: 0 });
    await expect(promise).rejects.toThrow('the backend has not finished it, 23 minutes after it was requested (status: in_progress, bootstrapStatus: pending)');
  });

  it.each([
    ['is not a date', 'soon'],
    ['is ahead of this clock', new Date(Date.now() + 3_600_000).toISOString()],
  ])('names no time since the request when the time on the ticket %s', async (_case, createdAt) => {
    const { promise } = run({ initial: ticket({ createdAt }), deadlineMs: 0 });
    await expect(promise).rejects.toThrow(/^the backend has not finished it \(status: pending/);
  });
});

describe('waitText', () => {
  it.each([
    [0, '0s'],
    [-5, '0s'],
    [1_499, '1s'],
    [89_000, '89s'],
    [90_000, '2 minutes'],
    [240_000, '4 minutes'],
    [20 * 60_000, '20 minutes'],
  ])('%d ms reads %s', (ms, text) => {
    expect(waitText(ms)).toBe(text);
  });
});

// The backend stamps a ticket failed after each run that fails, then starts the next run: the ticket goes back to
// in_progress and may complete minutes later.
describe('a ticket that reads failed between two runs of the backend', () => {
  const failed = (errorMessage = '[run] out of shared memory') => ticket({ status: 'failed', errorMessage });

  it('is followed through the next run to the database, not reported failed', async () => {
    const stages: ProvisionStage[] = [];
    const { promise, pollCalls } = run({
      initial: ticket({ status: 'in_progress' }),
      polls: [failed(), failed(), ticket({ status: 'in_progress' }), ticket({ status: 'completed', databaseId: 'db-id' }), done],
      failedGraceMs: 5_000,
      onStage: (stage) => stages.push(stage),
    });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(pollCalls).toHaveLength(5);
    // The wait between runs is still the database being made.
    expect(stages).toEqual(['provisioning', 'owner-setup']);
  });

  it('is followed when the first answer of the request is already failed', async () => {
    const { promise, request } = run({ initial: failed(), polls: [ticket({ status: 'in_progress' }), done], failedGraceMs: 5_000 });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('is followed on a resumed ticket, without a second request', async () => {
    const { promise, request } = run({ initial: failed(), polls: [failed(), done], resumeTicketId: 'ticket-1', failedGraceMs: 5_000 });
    await expect(promise).resolves.toEqual({ databaseId: 'db-id', ticketId: 'ticket-1', resumed: true });
    expect(request).not.toHaveBeenCalled();
  });

  it('fails once the ticket has stayed failed for the whole grace', async () => {
    const { promise, pollCalls } = run({
      initial: ticket(),
      polls: Array.from({ length: 200 }, () => failed()),
      failedGraceMs: 30,
      pollIntervalMs: 10,
    });
    const err = await promise.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvisionJobError);
    expect(err).toMatchObject({ ticketId: 'ticket-1', step: 'provisioning', ticketError: '[run] out of shared memory' });
    expect(pollCalls.length).toBeGreaterThan(1);
    expect(pollCalls.length).toBeLessThan(200);
  });

  it('starts the grace again for each run that fails', async () => {
    const { promise } = run({
      initial: ticket(),
      polls: [failed(), ticket({ status: 'in_progress' }), failed(), ticket({ status: 'in_progress' }), done],
      failedGraceMs: 5_000,
    });
    await expect(promise).resolves.toMatchObject({ databaseId: 'db-id' });
  });

  it('fails, rather than stays pending, when the wait of the call ends on a failed ticket', async () => {
    const { promise } = run({ initial: failed(), polls: Array.from({ length: 200 }, () => failed()), failedGraceMs: 60_000, deadlineMs: 30, pollIntervalMs: 10 });
    await expect(promise).rejects.toBeInstanceOf(ProvisionJobError);
  });

  it('fails at once on a single read with no time to wait', async () => {
    const { promise, pollCalls } = run({ initial: failed(), resumeTicketId: 'ticket-1', polls: [failed()], failedGraceMs: 60_000, deadlineMs: 0 });
    await expect(promise).rejects.toBeInstanceOf(ProvisionJobError);
    expect(pollCalls).toEqual(['ticket-1']);
  });

  it.each([
    ['a refusal the request earned', '[run] BILLING_PLAN_REQUIRED'],
    ['a refusal with no step before it', 'LIMIT_REACHED'],
    ['a name that is in use', '[run] duplicate key value violates unique constraint "database_schema_hash_key"'],
  ])('fails at once on %s, which every further run would repeat', async (_case, errorMessage) => {
    const { promise, pollCalls } = run({ initial: failed(errorMessage), failedGraceMs: 60_000 });
    await expect(promise).rejects.toMatchObject({ constructor: ProvisionJobError, ticketError: errorMessage });
    expect(pollCalls).toEqual([]);
  });

  it('still reports a failed owner setup at once', async () => {
    const { promise, pollCalls } = run({
      initial: ticket({ status: 'completed', databaseId: 'db-id', bootstrapStatus: 'failed', bootstrapError: 'owner copy failed' }),
      failedGraceMs: 60_000,
    });
    await expect(promise).rejects.toMatchObject({ constructor: ProvisionJobError, step: 'owner bootstrap' });
    expect(pollCalls).toEqual([]);
  });
});

describe('a provisioning request to a backend that never answers', () => {
  const limit = backendRequest.timeLimitMs;
  let server: http.Server;
  let endpoint: string;

  beforeEach(async () => {
    backendRequest.timeLimitMs = 300;
    server = http.createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
  });

  afterEach(async () => {
    backendRequest.timeLimitMs = limit;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('ends at the time limit, and the poll reads it as a failure to retry', async () => {
    const executor = createProvisionExecutor({ apiEndpoint: endpoint, modulesEndpoint: endpoint, bearer: 'test-token' });
    const err = await executor.poll('a0000000-0000-4000-8000-000000000001').catch((error: unknown) => error);

    expect(err).toMatchObject({ message: expect.stringContaining('nothing came within 0.3 s') });
    expect(isTransientProvisionError(err)).toBe(true);
  }, 5_000);
});

describe('a provisioning read whose answer has no list', () => {
  it('fails as a backend fault, so no ticket reads as none in flight', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: { databaseProvisionModules: null } }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
    try {
      const executor = createProvisionExecutor({ apiEndpoint: endpoint, modulesEndpoint: endpoint, bearer: 'test-token' });
      const err = await executor.listOwn({ databaseName: 'shop', ownerId: 'u1' }).catch((error: unknown) => error);

      expect(err).toMatchObject({ errors: [{ extensions: { code: 'INCOMPLETE_ANSWER' } }] });
      expect(isTransientProvisionError(err)).toBe(true);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
