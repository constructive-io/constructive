import {
  classifyGqlError,
  execGql,
  fetchExecutor,
  gqlRefusal,
  parseRetryAfterSeconds,
  timedFetch,
} from '../src';

const endpoint = 'https://compute.example.test/graphql';
const query = 'query Ping { __typename }';

test('execGql sends the document, variables, and bearer token and returns the data', async () => {
  const fetchFn = jest.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: { __typename: 'Query' } })),
  );
  const executor = fetchExecutor(endpoint, 'token', fetchFn);
  await expect(execGql(executor, query, {})).resolves.toEqual({ __typename: 'Query' });
  expect(fetchFn).toHaveBeenCalledWith(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer token',
    },
    body: JSON.stringify({ query, variables: {} }),
  });
});

test('GraphQL errors retain the code, HTTP status, and Retry-After', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () =>
    new Response(
      JSON.stringify({ errors: [{ extensions: { code: 'SCHEMA_BUILD_UNAVAILABLE' } }] }),
      { status: 503, headers: { 'Retry-After': '2' } },
    ),
  );
  await expect(execGql(executor, query, {})).rejects.toMatchObject({
    name: 'ComputeGqlError',
    kind: 'server',
    code: 'SCHEMA_BUILD_UNAVAILABLE',
    message: 'SCHEMA_BUILD_UNAVAILABLE',
    httpStatus: 503,
    retryAfterSeconds: 2,
  });
});

test('a refusal with an empty body still surfaces its HTTP status', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () =>
    new Response(null, { status: 401, statusText: 'Unauthorized' }),
  );
  await expect(execGql(executor, query, {})).rejects.toMatchObject({
    kind: 'auth',
    httpStatus: 401,
    message: 'HTTP 401: Unauthorized',
  });
});

test('an unreachable backend is classified from nested transport errors', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () => {
    throw new AggregateError([new Error('connect ECONNREFUSED ::1:3000')]);
  });
  await expect(execGql(executor, query, {})).rejects.toMatchObject({
    kind: 'offline',
    message: 'connect ECONNREFUSED ::1:3000',
  });
});

test('unknown codes stay unknown, and an RLS refusal stays denied', () => {
  expect(classifyGqlError('', 'toString')).toBe('unknown');
  expect(gqlRefusal('violates row-level security policy', [
    { extensions: { code: 'FORBIDDEN' } },
  ])).toMatchObject({ kind: 'denied', code: 'FORBIDDEN' });
  expect(gqlRefusal('No details', undefined)).toMatchObject({ kind: 'unknown' });
});

test('Retry-After accepts seconds and HTTP dates but not invalid values', () => {
  const now = new Date('2026-04-04T12:00:00Z');
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now.getTime());
  try {
    expect(parseRetryAfterSeconds(' 0 ')).toBe(0);
    expect(parseRetryAfterSeconds('Sat, 04 Apr 2026 12:00:05 GMT')).toBe(5);
    for (const value of [null, '', 'not-a-date', '-5', '1.5', '+3']) {
      expect(parseRetryAfterSeconds(value)).toBeUndefined();
    }
  } finally {
    clock.mockRestore();
  }
});

test('timedFetch preserves caller cancellation', async () => {
  const controller = new AbortController();
  const fetchFn = timedFetch(async (_url, init) => {
    controller.abort();
    expect(init?.signal?.aborted).toBe(true);
    return new Response();
  });
  await fetchFn(endpoint, { signal: controller.signal });
});
