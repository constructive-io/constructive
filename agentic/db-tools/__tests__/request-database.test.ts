import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { backendRequest, NoAnswerError, withRequestSignal } from '../src/graphql-http';
import {
  createProvisionExecutor,
  isTransientProvisionError,
  ProvisionPendingError,
  type ProvisionRequestExecutor,
  ProvisionSignedOutError,
  type ProvisionStage,
  type ProvisionTicket,
  ProvisionTicketLostError,
  requestDatabaseProvision,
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
    pollIntervalMs: 0,
    pollDeadlineMs: args.deadlineMs ?? 5_000,
    resumeTicketId: args.resumeTicketId,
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

  it('times out a ticket that never completes', async () => {
    const { promise, pollCalls } = run({ initial: ticket(), deadlineMs: 0 });
    await expect(promise).rejects.toThrow(/timed out.*status: pending.*bootstrapStatus: pending/);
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
