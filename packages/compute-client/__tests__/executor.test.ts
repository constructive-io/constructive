import {
  classifyGqlError,
  ComputeGqlError,
  execGql,
  fetchExecutor,
  gqlRefusal,
  isNothingDeleted,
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

test('an envelope without data or errors is not a successful query', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () => Response.json({}));
  await expect(execGql(executor, query, {})).rejects.toMatchObject({
    kind: 'unknown',
    message: 'HTTP 200 (invalid GraphQL response)',
  });
});

test('accepts explicit null data', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () => Response.json({ data: null }));
  await expect(execGql(executor, query, {})).resolves.toBeNull();
});

test.each([{}, [], [null, 42, { message: 123 }]])(
  'rejects malformed errors even with data (%j)',
  async (errors) => {
    const executor = fetchExecutor(endpoint, 'token', async () =>
      Response.json({ data: { __typename: 'Query' }, errors }),
    );
    await expect(execGql(executor, query, {})).rejects.toMatchObject({
      message: 'HTTP 200 (invalid GraphQL response)',
    });
  },
);

test('keeps valid refusals alongside malformed errors and retains transport metadata', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () =>
    Response.json(
      { errors: [null, { extensions: { code: 'SCHEMA_BUILD_UNAVAILABLE', retryAfterSeconds: 99 } }] },
      { status: 503, headers: { 'Retry-After': '2' } },
    ),
  );
  await expect(execGql(executor, query, {})).rejects.toMatchObject({
    kind: 'server',
    code: 'SCHEMA_BUILD_UNAVAILABLE',
    httpStatus: 503,
    retryAfterSeconds: 2,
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

// The server answers NOT_FOUND; an older server passed the database's message through.
test('a delete that matched no row is recognised by its code or by the older message', async () => {
  const executor = fetchExecutor(endpoint, 'token', async () =>
    Response.json({ data: null, errors: [{ message: 'Not found.', extensions: { code: 'NOT_FOUND', class: 'public' } }] }),
  );
  const refusal = await execGql(executor, query, {}).catch((err: unknown) => err);

  expect(isNothingDeleted(refusal)).toBe(true);
  expect(isNothingDeleted(new ComputeGqlError('unknown',
    "No values were deleted in collection 'functionSchedules' because no values you can delete were found matching these criteria."))).toBe(true);
  expect(isNothingDeleted(new ComputeGqlError('server', 'An unexpected error occurred.', 'INTERNAL_SERVER_ERROR'))).toBe(false);
  expect(isNothingDeleted(Object.assign(new Error('Not found.'), { code: 'NOT_FOUND' }))).toBe(false);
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
