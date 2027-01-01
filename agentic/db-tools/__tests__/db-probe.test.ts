// The network boundary is postGraphQL; classification stays real.
jest.mock('../src/graphql-http', () => ({
  ...jest.requireActual('../src/graphql-http'),
  postGraphQL: jest.fn(),
}));

import { awaitDataPlane, awaitTenantEndpoints, probeBoundDatabase, probeDatabase, probeDatabaseDataPlane, probeDatabaseSchemas } from '../src/db-probe';
import { type HttpGraphQLResponse, NoAnswerError, postGraphQL } from '../src/graphql-http';
import { configureHost } from '../src/host';
import { READINESS_QUERY } from '../src/readiness';

const mockPost = postGraphQL as jest.MockedFunction<typeof postGraphQL>;

const answer = (nodes: Record<string, unknown>[]): HttpGraphQLResponse<unknown> => ({
  httpStatus: 200,
  data: { databases: { nodes } },
  errors: [],
});
const failed = (
  message: string,
  extensions: Record<string, unknown> = {},
  httpStatus: number | null = 200,
): HttpGraphQLResponse<unknown> => ({ httpStatus, data: null, errors: [{ message, extensions }] });

const probe = () =>
  probeDatabase({
    endpoint: 'http://api.localhost:3000/graphql',
    bearer: 'account-token',
    databaseId: 'db-1',
    signInHint: 'Sign in from Settings.',
  });

beforeEach(() => {
  mockPost.mockReset();
});

describe('probeDatabase', () => {
  it('finds a live database with its hash', async () => {
    mockPost.mockResolvedValue(answer([{ id: 'db-1', name: 'myapp', ownerId: 'u1', hash: 'h1', suspendedAt: null }]));

    await expect(probe()).resolves.toEqual({
      status: 'found',
      databaseId: 'db-1',
      name: 'myapp',
      ownerId: 'u1',
      hash: 'h1',
    });
  });

  it('tells a suspended database apart from a live one', async () => {
    mockPost.mockResolvedValue(
      answer([
        { id: 'db-1', name: 'myapp', ownerId: 'u1', hash: 'h1', suspendedAt: '2026-10-01T00:00:00Z', suspendedReason: 'billing' },
      ]),
    );

    await expect(probe()).resolves.toMatchObject({
      status: 'suspended',
      suspendedAt: '2026-10-01T00:00:00Z',
      suspendedReason: 'billing',
    });
  });

  it('reports missing only when the backend answers with no such database', async () => {
    mockPost.mockResolvedValue(answer([]));

    await expect(probe()).resolves.toEqual({ status: 'missing', databaseId: 'db-1' });
  });

  it('never reads an unknown GraphQL error as missing', async () => {
    mockPost.mockResolvedValue(failed('relation "metaschema_public.database" does not exist'));

    await expect(probe()).resolves.toMatchObject({ status: 'unreachable', cause: 'error' });
  });

  it.each([
    ['a 403 FORBIDDEN', failed('Forbidden', { code: 'FORBIDDEN', httpStatus: 403 }, 403)],
    ['a 401', failed('HTTP 401: Unauthorized', { httpStatus: 401 }, 401)],
  ])('reads %s as a rejected account credential, with the sign-in hint', async (_case, response) => {
    mockPost.mockResolvedValue(response);

    const result = await probe();

    expect(result).toMatchObject({ status: 'unreachable', cause: 'auth' });
    expect(result.status === 'unreachable' && result.detail).toMatch(/Sign in from Settings\./);
  });

  it.each([
    ['a 5xx', failed('HTTP 502: Bad Gateway', { httpStatus: 502 }, 502), 'server'],
    ['a thrown fetch', failed('fetch failed', { code: 'NETWORK' }, null), 'network'],
  ])('reads %s as unreachable', async (_case, response, cause) => {
    mockPost.mockResolvedValue(response);

    await expect(probe()).resolves.toMatchObject({ status: 'unreachable', cause });
  });

  it('falls back to the older fields on a backend without hash, once', async () => {
    mockPost
      .mockResolvedValueOnce(failed('Cannot query field "hash" on type "Database".'))
      .mockResolvedValueOnce(answer([{ id: 'db-1', name: 'myapp', ownerId: 'u1' }]));

    const result = await probe();

    expect(result).toEqual({ status: 'found', databaseId: 'db-1', name: 'myapp', ownerId: 'u1', hash: undefined });
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[1][0].query).not.toMatch(/hash|suspended/);
  });

  it('asks the generated database model, as the account, with the id as a variable', async () => {
    mockPost.mockResolvedValue(answer([]));

    await probe();

    const [sent] = mockPost.mock.calls[0];
    expect(sent.endpoint).toBe('http://api.localhost:3000/graphql');
    expect(sent.headers).toEqual({ Authorization: 'Bearer account-token' });
    expect(sent.query).toContain('query DatabaseQuery($where: DatabaseFilter, $first: Int)');
    expect(sent.query).toMatch(/hash\s+suspendedAt\s+suspendedReason/);
    expect(sent.query).not.toContain('db-1');
    expect(sent.variables).toEqual({ where: { id: { equalTo: 'db-1' } }, first: 1 });
  });

  it.each(['suspendedAt', 'suspendedReason', 'suspended_at'])('selects only the older fields when the backend lacks %s', async (field) => {
    mockPost
      .mockResolvedValueOnce(failed(`Cannot query field "${field}" on type "Database".`))
      .mockResolvedValueOnce(answer([]));

    await expect(probe()).resolves.toEqual({ status: 'missing', databaseId: 'db-1' });

    const [retry] = mockPost.mock.calls[1];
    expect(retry.query).toMatch(/nodes\s*\{\s*id\s+name\s+ownerId\s*\}/);
    expect(retry.variables).toEqual(mockPost.mock.calls[0][0].variables);
  });

  it('reports the refusal of the older selection, without a third request', async () => {
    mockPost
      .mockResolvedValueOnce(failed('Cannot query field "hash" on type "Database".'))
      .mockResolvedValueOnce(failed('HTTP 502: Bad Gateway', { httpStatus: 502 }, 502));

    await expect(probe()).resolves.toMatchObject({ status: 'unreachable', cause: 'server' });
    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('does not read an answer without a databases list as missing', async () => {
    mockPost.mockResolvedValue({ httpStatus: 200, data: { databases: null }, errors: [] });

    await expect(probe()).resolves.toMatchObject({ status: 'unreachable', cause: 'error' });
  });
});

describe('probeDatabaseDataPlane', () => {
  const live = (): HttpGraphQLResponse<unknown> => ({ httpStatus: 200, data: { __typename: 'Query' }, errors: [] });

  it('reads a live app endpoint as present', async () => {
    mockPost.mockResolvedValue(live());

    await expect(probeDatabaseDataPlane('http://api-myapp.localhost/graphql')).resolves.toEqual({ status: 'present' });
  });

  it('reads a 404 from the app endpoint as a phantom', async () => {
    mockPost.mockResolvedValue(failed('HTTP 404: Not Found', { code: 'HTTP_ERROR', httpStatus: 404 }, 404));

    await expect(probeDatabaseDataPlane('http://api-myapp.localhost/graphql')).resolves.toEqual({ status: 'phantom' });
  });

  it('leaves an HTTP 200 masked internal error unknown so transient failures are not called a phantom', async () => {
    mockPost.mockResolvedValue(
      failed('An unexpected error occurred.', { code: 'INTERNAL_FAILURE', class: 'internal', http: 500 }, 200),
    );

    await expect(probeDatabaseDataPlane('http://api-myapp.localhost/graphql')).resolves.toMatchObject({ status: 'unknown' });
  });

  it.each([
    ['a network failure', failed('fetch failed', { code: 'NETWORK' }, null)],
    ['a 502 from a proxy', failed('HTTP 502: Bad Gateway', { code: 'HTTP_ERROR', httpStatus: 502 }, 502)],
  ])('leaves %s unknown, so a backend outage is not called a phantom', async (_case, response) => {
    mockPost.mockResolvedValue(response);

    await expect(probeDatabaseDataPlane('http://api-myapp.localhost/graphql')).resolves.toMatchObject({ status: 'unknown' });
  });

  it('reads a refused credential as present: the schema answered, the caller was refused', async () => {
    mockPost.mockResolvedValue(failed('Forbidden', { code: 'FORBIDDEN', httpStatus: 403 }, 403));

    await expect(probeDatabaseDataPlane('http://api-myapp.localhost/graphql')).resolves.toEqual({ status: 'present' });
  });
});

describe('awaitDataPlane', () => {
  const live = (): HttpGraphQLResponse<unknown> => ({ httpStatus: 200, data: { __typename: 'Query' }, errors: [] });
  const notFound = (): HttpGraphQLResponse<unknown> =>
    failed('HTTP 404: Not Found', { code: 'HTTP_ERROR', httpStatus: 404 }, 404);

  it('polls through transient 404s (404, 404, 200) and returns present', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(live()) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 500, pollMs: 5, post }),
    ).resolves.toEqual({ status: 'present' });
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('returns unrouted when 404 persists past the deadline', async () => {
    const post = jest.fn().mockResolvedValue(notFound()) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 30, pollMs: 5, post }),
    ).resolves.toEqual({ status: 'unrouted' });
    expect((post as unknown as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('stops polling immediately on a non-404 unknown response', async () => {
    const post = jest
      .fn()
      .mockResolvedValue(failed('HTTP 502: Bad Gateway', { code: 'HTTP_ERROR', httpStatus: 502 }, 502)) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 500, pollMs: 5, post }),
    ).resolves.toMatchObject({ status: 'unknown' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('throws NoAnswerError(stopped) when aborted during the wait', async () => {
    const controller = new AbortController();
    const post = jest.fn(async () => {
      controller.abort();
      return notFound();
    }) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 5_000, pollMs: 1_000, signal: controller.signal, post }),
    ).rejects.toThrow(NoAnswerError);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('uses remaining grace time for a bounded final probe and never overruns the deadline', async () => {
    const seenTimeouts: Array<number | undefined> = [];
    const post = jest
      .fn()
      .mockImplementationOnce(async (args: { timeoutMs?: number }) => {
        seenTimeouts.push(args.timeoutMs);
        return notFound();
      })
      .mockImplementationOnce(async (args: { timeoutMs?: number }) => {
        seenTimeouts.push(args.timeoutMs);
        return live();
      }) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 40, pollMs: 100, post }),
    ).resolves.toEqual({ status: 'present' });

    expect(post).toHaveBeenCalledTimes(2);
    expect(seenTimeouts[0]).toBeLessThanOrEqual(40);
    expect(seenTimeouts[1]).toBeLessThanOrEqual(25);
  });

  it('returns unknown rather than unrouted when a follow-up probe times out after a 404', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(failed('nothing came within 0.02 s', { code: 'NETWORK' }, null)) as unknown as typeof postGraphQL;

    await expect(
      awaitDataPlane('http://api-myapp.localhost/graphql', { deadlineMs: 40, pollMs: 100, post }),
    ).resolves.toMatchObject({ status: 'unknown' });
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe('probeDatabaseSchemas', () => {
  it('asks the app endpoint first, so a physical schema drop is a phantom even though the platform rows remain', async () => {
    mockPost.mockResolvedValue({ httpStatus: 404, data: null, errors: [{ message: 'HTTP 404: Not Found', extensions: { code: 'HTTP_ERROR', httpStatus: 404 } }] });

    await expect(probeDatabaseSchemas('db-1', { dataEndpoint: 'http://api-myapp.localhost/graphql' })).resolves.toEqual({ status: 'phantom' });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][0]).toMatchObject({ endpoint: 'http://api-myapp.localhost/graphql', query: READINESS_QUERY });
  });

  it('does not classify an HTTP 200 masked internal error on the app endpoint as phantom', async () => {
    configureHost({ account: () => null, backendConfig: () => undefined });
    mockPost.mockResolvedValueOnce(
      failed('An unexpected error occurred.', { code: 'INTERNAL_FAILURE', class: 'internal', http: 500 }, 200),
    );

    const result = await probeDatabaseSchemas('db-1', { dataEndpoint: 'http://api-myapp.localhost/graphql' });
    expect(result.status).toBe('unknown');
  });
});

describe('probeBoundDatabase', () => {
  it("sends the account bearer only to the host's control endpoint", async () => {
    configureHost({
      account: () => ({ userId: 'u1', accessToken: 'account-token' }),
      backendConfig: () => ({ apiEndpoint: 'http://api.host.test/graphql' }),
    });
    mockPost.mockResolvedValue(answer([{ id: 'db-1', ownerId: 'u1' }]));

    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({ status: 'found' });
    expect(mockPost).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'http://api.host.test/graphql',
        headers: { Authorization: 'Bearer account-token' },
      }),
    );
  });

  it('reads a 429 as the backend limiting requests, with the seconds to wait', async () => {
    configureHost({ account: () => ({ userId: 'u1', accessToken: 't' }), backendConfig: () => ({ apiEndpoint: 'http://api.host.test/graphql' }) });
    mockPost.mockResolvedValue({ httpStatus: 429, data: null, errors: [{ message: 'Too many requests.', extensions: { code: 'RATE_LIMITED', httpStatus: 429, retryAfterSeconds: 5 } }] });

    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({ status: 'unreachable', cause: 'rate-limited', detail: expect.stringContaining('5 seconds') });
  });

  it('waits for an account the host gives later, and is unreachable with cause auth when it rejects', async () => {
    configureHost({
      account: () => Promise.resolve({ userId: 'u1', accessToken: 'later-token' }),
      backendConfig: () => ({ apiEndpoint: 'http://api.host.test/graphql' }),
    });
    mockPost.mockResolvedValue(answer([{ id: 'db-1', ownerId: 'u1' }]));
    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({ status: 'found' });
    expect(mockPost).toHaveBeenCalledWith(expect.objectContaining({ headers: { Authorization: 'Bearer later-token' } }));

    mockPost.mockClear();
    configureHost({ account: () => Promise.reject(new Error('refresh failed')), backendConfig: () => ({ apiEndpoint: 'http://api.host.test/graphql' }) });
    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({ status: 'unreachable', cause: 'auth', detail: expect.stringContaining('refresh failed') });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('is unreachable with cause auth when signed out, without asking the backend', async () => {
    configureHost({ account: () => null, backendConfig: () => null, signInHint: 'Sign in from Settings.' });

    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({
      status: 'unreachable',
      cause: 'auth',
      detail: 'No one is signed in. Sign in from Settings.',
    });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('is unreachable with cause error when the host cannot give its session, and says why', async () => {
    const unusable = () => {
      throw new Error('CONSTRUCTIVE_API_ENDPOINT is not set, so the credential names no backend.');
    };
    configureHost({ account: unusable, backendConfig: unusable, signInHint: 'Sign in from Settings.' });

    await expect(probeBoundDatabase('db-1')).resolves.toMatchObject({
      status: 'unreachable',
      cause: 'error',
      detail: expect.stringMatching(/CONSTRUCTIVE_API_ENDPOINT is not set/),
    });
    expect(mockPost).not.toHaveBeenCalled();
  });
});

describe('awaitTenantEndpoints', () => {
  const APP = { name: 'app', endpoint: 'http://api-myapp.localhost/graphql' };
  const AUTH = { name: 'auth', endpoint: 'http://auth-myapp.localhost/graphql' };
  const live = (): HttpGraphQLResponse<unknown> => ({ httpStatus: 200, data: { __typename: 'Query' }, errors: [] });
  const unreachable = (): HttpGraphQLResponse<unknown> => failed('fetch failed (ENOTFOUND)', { code: 'NETWORK' }, null);
  /** A post that gives each endpoint its own answers in turn, repeating the last one. */
  const postBy = (answers: Record<string, Array<() => HttpGraphQLResponse<unknown>>>) =>
    jest.fn(async ({ endpoint }: { endpoint: string }) => {
      const queue = answers[endpoint];
      return (queue.length > 1 ? queue.shift()! : queue[0])();
    });

  it('waits for every endpoint, and asks again only the ones that have not answered', async () => {
    const post = postBy({ [APP.endpoint]: [live], [AUTH.endpoint]: [unreachable, unreachable, live] });
    const waiting = jest.fn();

    await expect(
      awaitTenantEndpoints([APP, AUTH], { deadlineMs: 500, pollMs: 5, post: post as unknown as typeof postGraphQL, onWaiting: waiting }),
    ).resolves.toEqual({ status: 'answering' });

    expect(post.mock.calls.filter(([args]) => args.endpoint === APP.endpoint)).toHaveLength(1);
    expect(post.mock.calls.filter(([args]) => args.endpoint === AUTH.endpoint)).toHaveLength(3);
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(waiting).toHaveBeenCalledWith([{ ...AUTH, detail: expect.stringContaining('ENOTFOUND') }]);
  });

  it('names the endpoints still silent at the deadline', async () => {
    const post = postBy({ [APP.endpoint]: [live], [AUTH.endpoint]: [unreachable] });

    await expect(
      awaitTenantEndpoints([APP, AUTH], { deadlineMs: 30, pollMs: 5, post: post as unknown as typeof postGraphQL }),
    ).resolves.toEqual({ status: 'unanswered', unanswered: [{ ...AUTH, detail: expect.stringContaining('ENOTFOUND') }] });
  });

  it.each([
    ['HTTP 404', failed('HTTP 404: Not Found', { code: 'HTTP_ERROR', httpStatus: 404 }, 404)],
    ['HTTP 502', failed('HTTP 502: Bad Gateway', { code: 'HTTP_ERROR', httpStatus: 502 }, 502)],
    ['HTTP 200 page that is not JSON', failed('HTTP 200: OK (the body was not JSON)', { httpStatus: 200 }, 200)],
  ])('does not take a gateway %s for an answer', async (_label, response) => {
    const post = jest.fn().mockResolvedValue(response) as unknown as typeof postGraphQL;

    await expect(awaitTenantEndpoints([AUTH], { deadlineMs: 20, pollMs: 5, post })).resolves.toMatchObject({ status: 'unanswered' });
  });

  it.each([
    ['sign-in', failed('sign in', { code: 'UNAUTHENTICATED', httpStatus: 401 }, 401)],
    ['forbidden', failed('no access', { code: 'FORBIDDEN', httpStatus: 403 }, 403)],
  ])('takes a %s refusal by the endpoint itself for an answer', async (_label, response) => {
    const post = jest.fn().mockResolvedValue(response) as unknown as typeof postGraphQL;
    const waiting = jest.fn();

    await expect(awaitTenantEndpoints([AUTH], { deadlineMs: 500, pollMs: 5, post, onWaiting: waiting })).resolves.toEqual({ status: 'answering' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(waiting).not.toHaveBeenCalled();
  });

  it('throws NoAnswerError(stopped) when aborted during the wait', async () => {
    const controller = new AbortController();
    const post = jest.fn(async () => {
      controller.abort();
      return unreachable();
    }) as unknown as typeof postGraphQL;

    await expect(
      awaitTenantEndpoints([AUTH], { deadlineMs: 5_000, pollMs: 1_000, signal: controller.signal, post }),
    ).rejects.toThrow(NoAnswerError);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
