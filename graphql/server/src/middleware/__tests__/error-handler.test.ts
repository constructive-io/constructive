import { Logger } from '@pgpmjs/logger';
import express from 'express';
import supertest from 'supertest';

import { createAgenticRouter } from '../../agentic';
import { errorHandler } from '../error-handler';

const jsonLimit = 100 * 1024;
const validJson = '{"query":"{ __typename }"}';
const testBody = validJson.padEnd(jsonLimit);

function createTestApp() {
  const app = express();
  app.use(createAgenticRouter());
  app.post('/graphql', (req, res) => res.json({ data: req.body }));
  app.get('/internal-error', () => {
    throw new Error('Server failure');
  });
  app.use(errorHandler);
  return supertest(app);
}

describe('HTTP request body errors', () => {
  const request = createTestApp();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accepts valid GraphQL JSON at the Express body limit', async () => {
    const res = await request.post('/graphql').type('json').send(testBody);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { query: '{ __typename }' } });
  });

  it('returns a GraphQL 413 with the parser limit for an oversized JSON body', async () => {
    const res = await request.post('/graphql').type('json').send(testBody + ' ');
    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      errors: [{
        message: 'The request body is too large.',
        extensions: { code: 'REQUEST_TOO_LARGE', class: 'public', http: 413, context: { limit: jsonLimit } }
      }]
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 413 }));
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('returns a GraphQL 400 without reflecting malformed JSON in the response or log', async () => {
    const malformed = '{"query": "example", "value": invalid-private-input}';
    const res = await request.post('/graphql').type('json').send(malformed);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      errors: [{
        message: 'The request body contains invalid JSON.',
        extensions: { code: 'BAD_USER_INPUT', class: 'public', http: 400 }
      }]
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls)).not.toContain('invalid-private-input');
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('preserves a parser 415 for unsupported encoding with the REST JSON envelope', async () => {
    const res = await request.post('/v1/threads')
      .type('json')
      .set('Content-Encoding', 'unsupported')
      .send('{}');
    expect(res.status).toBe(415);
    expect(res.body).toEqual({
      error: { code: 'INVALID_REQUEST_BODY', message: 'Unsupported Media Type' }
    });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 415 }));
  });

  it('still responds with HTTP 500 and logs unexpected errors at error level', async () => {
    const res = await request.get('/internal-error').accept('json');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(Logger.prototype.error).toHaveBeenCalled();
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });
});

describe('database unavailable', () => {
  const SERVICE_UNAVAILABLE_MESSAGE = 'The service is temporarily unavailable. Please retry in a moment.';
  const withCode = (message: string, code: string) => Object.assign(new Error(message), { code });

  /** An app whose routes fail with the given error, as resolution or auth would. */
  const failingApp = (fail: () => Error) => {
    const app = express();
    app.use((req, _res, next) => {
      (req as express.Request & { requestId?: string }).requestId = 'request-1';
      next();
    });
    app.all(['/graphql', '/v1/threads'], () => {
      throw fail();
    });
    app.use(errorHandler);
    return supertest(app);
  };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['a refused connection', () => withCode('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED')],
    ['a dropped connection', () => new Error('Connection terminated unexpectedly')],
    ['an administrator shutdown', () => withCode('terminating connection due to administrator command', '57P01')],
    ['a connection pool timeout', () => new Error('timeout exceeded when trying to connect')]
  ])('answers %s on /graphql with a retryable GraphQL 503', async (_label, fail) => {
    const res = await failingApp(fail).post('/graphql').type('json').send(validJson);

    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body).toEqual({
      errors: [{
        message: SERVICE_UNAVAILABLE_MESSAGE,
        extensions: { code: 'SERVICE_UNAVAILABLE', class: 'public', http: 503, requestId: 'request-1' }
      }]
    });
    // The driver's text is logged once, without a stack, and never sent.
    expect(res.text).not.toContain(fail().message);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.objectContaining({
      event: 'database_unavailable',
      cause: fail().message,
      requestId: 'request-1'
    }));
    expect(JSON.stringify(jest.mocked(Logger.prototype.warn).mock.calls)).not.toContain('"stack"');
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('answers /graphql/ the same way as /graphql', async () => {
    const res = await failingApp(() => new Error('Connection terminated unexpectedly'))
      .post('/graphql/')
      .type('json')
      .send(validJson);

    expect(res.status).toBe(503);
    expect(res.body.errors[0].extensions).toEqual(expect.objectContaining({ code: 'SERVICE_UNAVAILABLE' }));
  });

  it('answers other routes with the JSON envelope and the same retry hint', async () => {
    const res = await failingApp(() => withCode('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED'))
      .get('/v1/threads')
      .accept('json');

    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: SERVICE_UNAVAILABLE_MESSAGE, requestId: 'request-1' }
    });
  });

  it('keeps answering other timeouts with 504', async () => {
    const res = await failingApp(() => new Error('upstream request timeout')).get('/v1/threads').accept('json');

    expect(res.status).toBe(504);
    expect(res.headers['retry-after']).toBeUndefined();
    expect(res.body.error.code).toBe('GATEWAY_TIMEOUT');
  });
});
