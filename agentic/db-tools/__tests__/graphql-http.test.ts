import * as http from 'http';
import type { AddressInfo } from 'net';

import {
  answerText,
  backendFetch,
  backendRequest,
  classifyBackendErrors,
  type GraphQLError,
  postGraphQL,
  statusAdapter,
  type TransportFailure,
  transportFailure,
  withRequestSignal,
} from '../src/graphql-http';

const ENDPOINT = 'http://api-myapp.example.test/graphql';

const respond = (status: number, body?: unknown, statusText = '') =>
  jest.fn(async () =>
    body === undefined
      ? new Response('', { status, statusText })
      : new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/json' } }),
  ) as unknown as typeof fetch;

const SUSPENDED_BODY = {
  errors: [{ message: 'Access to this database is suspended.', extensions: { code: 'ACCESS_SUSPENDED' } }],
};

describe('postGraphQL', () => {
  it('sends the operation name only when it is set', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchFn = jest.fn(async (_url: unknown, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const query = 'query First { __typename } query Second { __typename }';

    await postGraphQL({ endpoint: ENDPOINT, query, operationName: 'Second', fetchFn });
    await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn });

    expect(bodies).toEqual([
      { query, variables: {}, operationName: 'Second' },
      { query: '{ __typename }', variables: {} },
    ]);
  });

  it('keeps the code of a 403 body and adds the status', async () => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn: respond(403, SUSPENDED_BODY, 'Forbidden') });

    expect(result.httpStatus).toBe(403);
    expect(result.errors).toEqual([
      {
        message: 'Access to this database is suspended.',
        extensions: { code: 'ACCESS_SUSPENDED', httpStatus: 403 },
      },
    ]);
    expect(classifyBackendErrors(result.errors)).toBe('suspended');
  });

  it('turns a 403 without a body into an error with its status that still reads as a refusal', async () => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn: respond(403, undefined, 'Forbidden') });

    expect(result).toEqual({
      httpStatus: 403,
      data: null,
      errors: [{ message: 'HTTP 403: Forbidden', extensions: { httpStatus: 403 } }],
    });
    expect(classifyBackendErrors(result.errors)).toBe('forbidden');
  });

  it.each([503, 429, 404])('says the status of a %i without a GraphQL body', async (status) => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn: respond(status) });

    expect(answerText(result.errors)).toBe(`the backend answered with HTTP ${status}`);
  });

  it('reports a fetch that threw as NETWORK, with no status', async () => {
    const fetchFn = jest.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    }) as unknown as typeof fetch;

    const result = await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn });

    expect(result.httpStatus).toBeNull();
    expect(result.errors).toEqual([{ message: 'fetch failed (ECONNREFUSED)', extensions: { code: 'NETWORK' } }]);
    expect(classifyBackendErrors(result.errors)).toBe('network');
  });

  it('gives the SDK clients the same errors through statusAdapter', async () => {
    const adapter = statusAdapter(ENDPOINT, { Authorization: 'Bearer t' }, respond(403, SUSPENDED_BODY));

    const failed = await adapter.execute('{ __typename }');
    const ok = await statusAdapter(ENDPOINT, {}, respond(200, { data: { __typename: 'Query' } })).execute(
      '{ __typename }',
    );

    expect(failed).toMatchObject({ ok: false, data: null, errors: [{ extensions: { code: 'ACCESS_SUSPENDED' } }] });
    expect(ok).toEqual({ ok: true, data: { __typename: 'Query' }, errors: undefined });
  });
});

describe('classifyBackendErrors', () => {
  const error = (message: string, extensions?: Record<string, unknown>): GraphQLError => ({ message, extensions });

  it.each<[string, GraphQLError[], ReturnType<typeof classifyBackendErrors>]>([
    ['ACCESS_SUSPENDED beats the 403 it came with', [error('x', { code: 'ACCESS_SUSPENDED', httpStatus: 403 })], 'suspended'],
    ['no response', [error('fetch failed', { code: 'NETWORK' })], 'network'],
    ['a 5xx', [error('Bad Gateway', { httpStatus: 502 })], 'server'],
    ['a 429', [error('Too Many Requests', { httpStatus: 429 })], 'rate-limited'],
    ["the SDK adapter's HTTP 503 text", [error('HTTP 503: Service Unavailable')], 'server'],
    [
      'a 429 the server put inside an HTTP 200 answer',
      [error('Too many requests are in flight for this API. Please retry in a moment.', { code: 'CONCURRENCY_LIMIT_REACHED', class: 'public', http: 429 })],
      'rate-limited',
    ],
    ['a 401', [error('Unauthorized', { httpStatus: 401 })], 'auth'],
    ['UNAUTHENTICATED', [error('x', { code: 'UNAUTHENTICATED' })], 'auth'],
    ['FORBIDDEN', [error('x', { code: 'FORBIDDEN' })], 'forbidden'],
    // The text never decides: the server sends a code for what it means to show.
    ['the text of an expired jwt with no code', [error('jwt expired')], 'graphql'],
    ['the text of a permission refusal with no code', [error('permission denied for table database')], 'graphql'],
    [
      'an internal error that keeps a FORBIDDEN code',
      [error('An unexpected error occurred.', { code: 'FORBIDDEN', class: 'internal', errorId: '0123456789abcdef' })],
      'graphql',
    ],
    ['anything else', [error('Cannot query field "hash" on type "Database".')], 'graphql'],
  ])('%s', (_case, errors, kind) => {
    expect(classifyBackendErrors(errors)).toBe(kind);
  });
});

describe('a 429 with Retry-After', () => {
  it('keeps the seconds the backend asks to wait on each error', async () => {
    const fetchFn = jest.fn(async () =>
      new Response(JSON.stringify({ errors: [{ message: 'Too many requests.', extensions: { code: 'RATE_LIMITED', class: 'public' } }] }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '12' },
      }),
    ) as unknown as typeof fetch;

    const result = await postGraphQL({ endpoint: ENDPOINT, query: '{ __typename }', fetchFn });

    expect(result.errors[0].extensions).toMatchObject({ code: 'RATE_LIMITED', httpStatus: 429, retryAfterSeconds: 12 });
  });
});

/** A backend on 127.0.0.1 that answers each request with `act`; `closed` settles when the last request's connection closes. */
async function backend(act: (req: http.IncomingMessage, res: http.ServerResponse) => void) {
  let closed = Promise.resolve();
  const server = http.createServer((req, res) => {
    closed = new Promise((resolve) => req.socket.once('close', () => resolve()));
    act(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    closed: () => closed,
    stop: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

const LIST = 'query ListDatabases { databases(first: 100) { nodes { id name } } }';

const cut = (_req: http.IncomingMessage, res: http.ServerResponse) => {
  const text = JSON.stringify({ data: { databases: { nodes: [] } } });
  res.writeHead(200, { 'content-type': 'application/json', 'content-length': String(text.length) });
  res.write(text.slice(0, 10));
  setTimeout(() => res.socket?.destroy(), 20);
};

describe('a backend request always ends', () => {
  const limit = backendRequest.timeLimitMs;
  beforeEach(() => {
    backendRequest.timeLimitMs = 300;
  });
  afterEach(() => {
    backendRequest.timeLimitMs = limit;
  });

  it('ends at the time limit when the backend never answers, and closes the connection', async () => {
    const server = await backend(() => undefined);
    try {
      const result = await postGraphQL({ endpoint: `http://127.0.0.1:${server.port}/graphql`, query: LIST });

      expect(result).toMatchObject({ httpStatus: null, data: null, errors: [{ message: 'nothing came within 0.3 s', extensions: { code: 'NETWORK' } }] });
      expect(classifyBackendErrors(result.errors)).toBe('network');
      await server.closed();
    } finally {
      await server.stop();
    }
  });

  it.each([
    ['127.0.0.1', '127.0.0.1'],
    ['a *.localhost host', 'api.localhost'],
  ])('reads an answer cut short as no answer on %s, never as an answer', async (_case, host) => {
    const server = await backend(cut);
    try {
      const result = await postGraphQL({ endpoint: `http://${host}:${server.port}/graphql`, query: LIST });

      expect(result).toMatchObject({ httpStatus: null, data: null, errors: [{ extensions: { code: 'NETWORK' } }] });
      expect(classifyBackendErrors(result.errors)).toBe('network');
    } finally {
      await server.stop();
    }
  });

  it('ends a request when the run is stopped, and closes the connection', async () => {
    backendRequest.timeLimitMs = 10_000;
    const server = await backend(() => undefined);
    const run = new AbortController();
    try {
      const pending = withRequestSignal(run.signal, () => postGraphQL({ endpoint: `http://127.0.0.1:${server.port}/graphql`, query: LIST }));
      setTimeout(() => run.abort(), 50);

      // A stop is not an answer to classify: it throws, so no caller retries after it.
      await expect(pending).rejects.toMatchObject({ name: 'NoAnswerError', reason: 'stopped' });
      await server.closed();
    } finally {
      await server.stop();
    }
  });
});

describe('a change that got no answer', () => {
  const limit = backendRequest.timeLimitMs;
  beforeEach(() => {
    backendRequest.timeLimitMs = 300;
  });
  afterEach(() => {
    backendRequest.timeLimitMs = limit;
  });

  it('says the change may have been applied when the request reached the backend', async () => {
    const server = await backend(() => undefined);
    try {
      const result = await postGraphQL({ endpoint: `http://127.0.0.1:${server.port}/graphql`, query: 'mutation Drop { deleteDatabase(input: { id: "d1" }) { clientMutationId } }' });

      expect(answerText(result.errors)).toBe('the backend did not answer (nothing came within 0.3 s); the change may have been applied all the same');
      expect(transportFailure(result.errors)).toMatchObject({ code: 'backend-unreachable', hint: 'Check whether the change was applied before you retry it.' });
    } finally {
      await server.stop();
    }
  });

  it('tells whether a request may have reached the backend', async () => {
    const server = await backend(() => undefined);
    const closed = await backend(() => undefined);
    await closed.stop();
    try {
      const fetchFn = backendFetch();
      const ask = (port: number) => fetchFn(`http://127.0.0.1:${port}/graphql`, { method: 'POST', body: '{}' }).catch((error: unknown) => error);

      expect(await ask(server.port)).toMatchObject({ reason: 'time-limit', mayHaveArrived: true });
      expect(await ask(closed.port)).toMatchObject({ reason: 'unreachable', mayHaveArrived: false });
    } finally {
      await server.stop();
    }
  });
});

describe('a request started after the stop', () => {
  it('is never sent, so it cannot have reached the backend', async () => {
    const run = new AbortController();
    run.abort();
    const send = jest.fn(async () => new Response('{"data":{}}', { status: 200 })) as unknown as typeof fetch;

    const outcome = await withRequestSignal(run.signal, () => backendFetch(send)(ENDPOINT, { method: 'POST', body: JSON.stringify({ query: DROP }) })).catch((error: unknown) => error);

    expect(send).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ name: 'NoAnswerError', reason: 'stopped', mayHaveArrived: false });
  });
});

describe('a change whose answer failed', () => {
  it.each<[string, typeof fetch]>([
    ['a 503 without a body', respond(503)],
    ['a 500 with errors', respond(500, { errors: [{ message: 'boom' }] })],
    ['an answer without its data', respond(200, { data: {} })],
  ])('%s may have applied it: check first, and do not retry as is', async (_case, fetchFn) => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: DROP, fetchFn });

    expect(answerText(result.errors)).toMatch(/; the change may have been applied all the same$/);
    expect(transportFailure(result.errors)).toMatchObject({ code: 'backend-error', hint: 'Check whether the change was applied before you retry it.', retryable: false });
  });

  it('a 503 for an API not prepared yet never ran it: wait as long as it asks, then retry', async () => {
    const notPrepared = { message: "This API's schema cannot be prepared right now. Please retry in a moment.", extensions: { code: 'SCHEMA_BUILD_UNAVAILABLE', class: 'public', http: 503 } };
    const fetchFn = (async () => new Response(JSON.stringify({ errors: [notPrepared] }), { status: 503, headers: { 'Retry-After': '2' } })) as unknown as typeof fetch;

    const result = await postGraphQL({ endpoint: ENDPOINT, query: DROP, fetchFn });

    expect(result.errors).toMatchObject([{ extensions: { code: 'SCHEMA_BUILD_UNAVAILABLE', httpStatus: 503, retryAfterSeconds: 2 } }]);
    expect(result.errors[0].extensions).not.toHaveProperty('mayHaveApplied');
    expect(transportFailure(result.errors)).toMatchObject({ code: 'backend-error', hint: expect.stringMatching(/^Wait 2 seconds, then retry;/), retryable: true });
  });

  it('a 200 whose body is not JSON may have applied it too', async () => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: DROP, fetchFn: respond(200) });

    expect(result.errors).toMatchObject([{ extensions: { httpStatus: 200, mayHaveApplied: true } }]);
    expect(answerText(result.errors)).toMatch(/; the change may have been applied all the same$/);
  });

  it('a change that got no answer is not retried as is either', () => {
    const lost: GraphQLError = { message: 'nothing came within 40 s', extensions: { code: 'NETWORK', mayHaveApplied: true } };

    expect(transportFailure([lost])).toMatchObject({ code: 'backend-unreachable', retryable: false });
  });
});

describe('an answer without the data the query asked for', () => {
  it.each<[string, unknown]>([
    ['no data', { data: null }],
    ['an empty object', {}],
    ['no field of the query', { data: {} }],
    ['no list in place of a connection', { data: { databases: null } }],
    ['a connection with no nodes', { data: { databases: { nodes: null } } }],
  ])('is a backend fault: %s', async (_case, body) => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: LIST, fetchFn: respond(200, body) });

    expect(result).toMatchObject({ httpStatus: 200, data: null, errors: [{ extensions: { code: 'INCOMPLETE_ANSWER', httpStatus: 200 } }] });
    expect(classifyBackendErrors(result.errors)).toBe('server');
  });

  it.each<[string, string, unknown]>([
    ['a field the schema lets be null', '{ currentUser { id } }', { data: { currentUser: null } }],
    ['an aliased connection', '{ mine: databases { nodes { id } } }', { data: { mine: { nodes: [] } } }],
    ['a field the query may skip', 'query ($all: Boolean!) { databases @include(if: $all) { nodes { id } } }', { data: {} }],
    ['a column named nodes that is no list', '{ blueprint(id: "b1") { id nodes } }', { data: { blueprint: { id: 'b1', nodes: null } } }],
  ])('keeps %s', async (_case, query, body) => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query, fetchFn: respond(200, body) });

    expect(result.errors).toEqual([]);
  });

  it('gives the answer to a document of the caller as the server gave it', async () => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: LIST, verbatim: true, fetchFn: respond(200, { data: { databases: null } }) });

    expect(result).toEqual({ httpStatus: 200, data: { databases: null }, errors: [] });
  });

  it('still needs the data of an answer without errors, for a document of the caller', async () => {
    const result = await postGraphQL({ endpoint: ENDPOINT, query: LIST, verbatim: true, fetchFn: respond(200, { data: null }) });

    expect(result.errors).toMatchObject([{ extensions: { code: 'INCOMPLETE_ANSWER' } }]);
  });
});

const DROP = 'mutation Drop { deleteDatabase(input: { id: "d1" }) { clientMutationId } }';

describe('transportFailure', () => {
  const error = (message: string, extensions?: Record<string, unknown>): GraphQLError => ({ message, extensions });

  it.each<[string, GraphQLError[], Partial<TransportFailure>]>([
    ['no answer', [error('fetch failed (ECONNREFUSED)', { code: 'NETWORK' })], { code: 'backend-unreachable', retryable: true }],
    ['a 500', [error('Internal error', { httpStatus: 500 })], { code: 'backend-error', retryable: true }],
    ['an answer without its data', [error('without databases', { code: 'INCOMPLETE_ANSWER', httpStatus: 200 })], { code: 'backend-error', retryable: true }],
    [
      'a 429 with Retry-After',
      [error('Too many requests', { httpStatus: 429, retryAfterSeconds: 2 })],
      { code: 'rate-limited', detail: expect.stringContaining('asks to wait 2 seconds'), hint: 'Wait 2 seconds, then retry.', retryable: true },
    ],
  ])('%s', (_case, errors, expected) => {
    expect(transportFailure(errors)).toMatchObject(expected);
  });

  it('leaves an answer the backend refused to the caller', () => {
    expect(transportFailure([error('x', { code: 'FORBIDDEN', httpStatus: 403 })])).toBeUndefined();
  });
});
