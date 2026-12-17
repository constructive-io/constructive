import { Logger } from '@pgpmjs/logger';
import type { PgpmOptions } from '@pgpmjs/types';
import express from 'express';
import supertest from 'supertest';

const mockPgQueryContext = jest.fn();

jest.mock('pg-query-context', () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockPgQueryContext(...args)
}));

import type { ApiStructure } from '../../types';
import { authenticateRequest, createAuthenticateMiddleware } from '../auth';

const SERVICE_UNAVAILABLE_MESSAGE = 'The service is temporarily unavailable. Please retry in a moment.';
const withCode = (message: string, code: string) => Object.assign(new Error(message), { code });

const createApi = (): ApiStructure =>
  ({
    apiId: 'api-1',
    databaseId: 'db-1',
    tenantPool: {} as ApiStructure['tenantPool'],
    rlsModule: {
      authenticate: 'authenticate',
      privateSchema: { schemaName: 'auth_private' }
    }
  }) as unknown as ApiStructure;

const createApp = () => {
  const app = express();
  app.use((req, _res, next) => {
    req.requestId = 'request-1';
    req.api = createApi();
    next();
  });
  app.use(createAuthenticateMiddleware({} as PgpmOptions));
  app.all(['/graphql', '/v1/threads'], (_req, res) => {
    res.status(200).json({ ok: true });
  });
  return supertest(app);
};

describe('auth middleware when the database cannot be reached', () => {
  beforeEach(() => {
    mockPgQueryContext.mockReset();
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'info').mockImplementation(() => undefined);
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
    mockPgQueryContext.mockRejectedValueOnce(fail());

    const res = await createApp()
      .post('/graphql')
      .set('Authorization', 'Bearer token-123')
      .send({ query: '{ __typename }' });

    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body).toEqual({
      errors: [{
        message: SERVICE_UNAVAILABLE_MESSAGE,
        extensions: { code: 'SERVICE_UNAVAILABLE', class: 'public', http: 503, requestId: 'request-1' }
      }]
    });
    expect(res.text).not.toContain(fail().message);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.objectContaining({
      event: 'database_unavailable',
      cause: fail().message,
      requestId: 'request-1',
      databaseId: 'db-1'
    }));
    expect(Logger.prototype.info).not.toHaveBeenCalled();
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('answers other routes with the JSON envelope and the same retry hint', async () => {
    mockPgQueryContext.mockRejectedValueOnce(withCode('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED'));

    const res = await createApp()
      .get('/v1/threads')
      .set('Authorization', 'Bearer token-123');

    expect(res.status).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: SERVICE_UNAVAILABLE_MESSAGE, requestId: 'request-1' }
    });
  });

  it('returns SERVICE_UNAVAILABLE from authenticateRequest for callers such as WebSocket auth', async () => {
    mockPgQueryContext.mockRejectedValueOnce(withCode('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED'));

    const req = {
      api: createApi(),
      headers: { authorization: 'Bearer token-123' },
      requestId: 'request-1',
      get: (): undefined => undefined
    } as unknown as express.Request;

    const failure = await authenticateRequest(req, {} as PgpmOptions);

    expect(failure?.status).toBe(503);
    expect(failure?.headers).toEqual({ 'Retry-After': '5' });
    expect(failure?.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('keeps answering unexpected auth errors as INTERNAL_FAILURE', async () => {
    mockPgQueryContext.mockRejectedValueOnce(new Error('function auth_private.authenticate(text) does not exist'));

    const res = await createApp()
      .post('/graphql')
      .set('Authorization', 'Bearer token-123')
      .send({ query: '{ __typename }' });

    expect(res.status).toBe(200);
    expect(res.headers['retry-after']).toBeUndefined();
    expect(res.body.errors[0].extensions.code).toBe('INTERNAL_FAILURE');
    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'auth_query_failed',
      requestId: 'request-1',
      databaseId: 'db-1'
    }));
    expect(Logger.prototype.info).not.toHaveBeenCalled();
  });

  it('emits no info logs on anonymous or authenticated requests and sets req.authMode', async () => {
    const anonReq = {
      api: createApi(),
      headers: {},
      requestId: 'req-anon',
      get: (): undefined => undefined
    } as unknown as express.Request;

    expect(await authenticateRequest(anonReq, {} as PgpmOptions)).toBeUndefined();
    expect(anonReq.authMode).toBe('anonymous');
    expect(Logger.prototype.info).not.toHaveBeenCalled();

    mockPgQueryContext.mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'tok-1', user_id: 'user-1' }] });
    const bearerReq = {
      api: createApi(),
      headers: { authorization: 'Bearer token-123' },
      requestId: 'req-bearer',
      get: (): undefined => undefined
    } as unknown as express.Request;

    expect(await authenticateRequest(bearerReq, {} as PgpmOptions)).toBeUndefined();
    expect(bearerReq.authMode).toBe('bearer');
    expect(Logger.prototype.info).not.toHaveBeenCalled();
    expect(Logger.prototype.debug).toHaveBeenCalledWith('[auth] Auth success: user_id=user-1');

    const strictReq = {
      api: createApi(),
      headers: {},
      requestId: 'req-strict',
      get: (): undefined => undefined
    } as unknown as express.Request;
    const strictFailure = await authenticateRequest(strictReq, { server: { strictAuth: true } } as PgpmOptions);
    expect(strictFailure?.status).toBe(503);
    expect(strictReq.authMode).toBe('anonymous');
  });
});
