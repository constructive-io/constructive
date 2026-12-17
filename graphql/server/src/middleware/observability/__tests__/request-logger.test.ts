import { errors } from '@constructive-io/errors';
import { Logger } from '@pgpmjs/logger';
import express from 'express';
import supertest from 'supertest';

import { respondWithError, respondWithGraphQLError } from '../../../errors/graphql-response';
import { errorHandler } from '../../error-handler';
import { mergeGraphQLSummary } from '../graphql-summary';
import { createRequestLogger } from '../request-logger';

/** Exact anomaly regex from constructive-cloud `test-suites/dashboard/src/cluster/collect.ts:34`. */
const CLOUD_LOGSCAN_ERROR_RE = /(panic:|\bfatal\b|level=error|"level"\s*:\s*"error"|\berror\b|traceback)/i;

const buildApp = () => {
  const app = express();
  app.use(createRequestLogger({ observabilityEnabled: false }));

  app.get('/healthz', (_req, res) => {
    res.status(200).send('OK');
  });

  app.options('/graphql', (_req, res) => {
    res.status(200).end();
  });

  app.post('/graphql', (req, res, next) => {
    req.api = {
      apiId: 'api-123',
      databaseId: 'db-456',
      schema: ['auth_public'],
      anonRole: 'anonymous',
      roleName: 'authenticated',
      tenantPool: {} as never
    };

    const scenario = req.get('x-test-scenario');
    if (scenario === 'anon-empty-token') {
      // Mirrors auth.ts setting `req.token = {}` on anonymous requests.
      req.token = {};
      req.authMode = 'anonymous';
      mergeGraphQLSummary(req, {
        operationType: 'mutation',
        operationName: 'SignUp',
        rootFields: ['signUp'],
        errorCodes: ['INVITE_NOT_FOUND'],
        errorClass: 'public'
      });
      res.status(200).json({ errors: [{ message: 'INVITE_NOT_FOUND', extensions: { code: 'INVITE_NOT_FOUND' } }] });
      return;
    }

    if (scenario === 'rate-limited') {
      req.authMode = 'anonymous';
      respondWithGraphQLError(res, errors.RATE_LIMITED(), { status: 429 });
      return;
    }

    if (scenario === 'schema-build-unavailable') {
      req.authMode = 'anonymous';
      mergeGraphQLSummary(req, {
        operationType: 'mutation',
        operationName: 'OwnerSignIn',
        rootFields: ['signIn']
      });
      respondWithGraphQLError(res, errors.SCHEMA_BUILD_UNAVAILABLE(), { status: 503 });
      return;
    }

    if (scenario === 'access-suspended') {
      req.authMode = 'cookie';
      respondWithError(req, res, errors.ACCESS_SUSPENDED({ reason: 'billing' }), { status: 403 });
      return;
    }

    if (scenario === 'csrf-refusal') {
      req.authMode = 'cookie';
      const csrfErr = Object.assign(new Error('CSRF token missing'), { code: 'CSRF_TOKEN_MISSING' });
      next(csrfErr);
      return;
    }

    if (scenario === 'header-actor-ok') {
      req.authMode = 'header';
      mergeGraphQLSummary(req, {
        operationType: 'query',
        operationName: 'InternalFetch',
        rootFields: ['users']
      });
      res.status(200).json({ data: { users: [] } });
      return;
    }

    if (scenario === 'internal-500') {
      req.authMode = 'bearer';
      req.token = { user_id: 'user-789' };
      mergeGraphQLSummary(req, {
        operationType: 'mutation',
        operationName: 'SignIn',
        rootFields: ['signIn'],
        errorCodes: ['INTERNAL_SERVER_ERROR'],
        errorClass: 'internal',
        errorId: '0123456789abcdef'
      });
      res.status(200).json({ errors: [{ message: 'An unexpected error occurred.' }] });
      return;
    }

    res.status(200).json({ data: { __typename: 'Query' } });
  });

  app.use(errorHandler);
  return supertest(app);
};

describe('createRequestLogger GraphQL summary logging', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'info').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps /healthz and OPTIONS /graphql silent at info/warn/error', async () => {
    const app = buildApp();
    await app.get('/healthz').expect(200);
    await app.options('/graphql').expect(200);

    expect(Logger.prototype.info).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
    expect(Logger.prototype.error).not.toHaveBeenCalled();
  });

  it('logs public refusals at info, reports auth=anon for empty req.token, and avoids logscan false positives', async () => {
    const app = buildApp();
    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io:3000')
      .set('X-Request-Id', 'req-123')
      .set('x-test-scenario', 'anon-empty-token')
      .send({})
      .expect(200);

    expect(Logger.prototype.warn).not.toHaveBeenCalled();
    expect(Logger.prototype.error).not.toHaveBeenCalled();
    expect(Logger.prototype.info).toHaveBeenCalledTimes(1);

    const entry = jest.mocked(Logger.prototype.info).mock.calls[0][0] as Record<string, unknown>;
    expect(entry).toMatchObject({
      event: 'graphql_request',
      requestId: 'req-123',
      host: 'auth-myapp.dev.constructive.io',
      databaseId: 'db-456',
      apiId: 'api-123',
      schemas: ['auth_public'],
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'SignUp',
      rootFields: ['signUp'],
      statusCode: 200,
      outcome: 'refused',
      errorCodes: ['INVITE_NOT_FOUND'],
      errorClass: 'public'
    });
    expect(entry.userId).toBeUndefined();
    expect(CLOUD_LOGSCAN_ERROR_RE.test(JSON.stringify({ level: 'info', scope: 'server', ...entry }))).toBe(false);

    // Debug completion line must accurately report auth=anon when req.token is {}.
    const debugMessages = jest.mocked(Logger.prototype.debug).mock.calls.map((c) => String(c[0]));
    expect(debugMessages.some((m) => m.includes('<- 200') && m.includes('auth=anon'))).toBe(true);
  });

  it('logs retryable 429 and 503 refusals at warn without tripping logscan', async () => {
    const app = buildApp();
    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io')
      .set('x-test-scenario', 'rate-limited')
      .send({})
      .expect(429);

    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io')
      .set('x-test-scenario', 'schema-build-unavailable')
      .send({})
      .expect(503);

    expect(Logger.prototype.error).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledTimes(2);

    const first = jest.mocked(Logger.prototype.warn).mock.calls[0][0] as Record<string, unknown>;
    const second = jest.mocked(Logger.prototype.warn).mock.calls[1][0] as Record<string, unknown>;

    expect(first).toMatchObject({
      event: 'graphql_request',
      statusCode: 429,
      outcome: 'refused',
      errorCodes: ['RATE_LIMITED'],
      errorClass: 'public'
    });
    expect(second).toMatchObject({
      event: 'graphql_request',
      operationName: 'OwnerSignIn',
      rootFields: ['signIn'],
      statusCode: 503,
      outcome: 'refused',
      errorCodes: ['SCHEMA_BUILD_UNAVAILABLE'],
      errorClass: 'public'
    });
    expect(CLOUD_LOGSCAN_ERROR_RE.test(JSON.stringify({ level: 'warn', scope: 'server', ...first }))).toBe(false);
    expect(CLOUD_LOGSCAN_ERROR_RE.test(JSON.stringify({ level: 'warn', scope: 'server', ...second }))).toBe(false);
  });

  it('captures pre-graphile standing 403 and CSRF 403 refusals in the graphql_request summary', async () => {
    const app = buildApp();
    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io')
      .set('x-test-scenario', 'access-suspended')
      .send({})
      .expect(403);

    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io')
      .set('Accept', 'application/json')
      .set('x-test-scenario', 'csrf-refusal')
      .send({})
      .expect(403);

    const infoEntries = jest.mocked(Logger.prototype.info).mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(infoEntries).toHaveLength(2);
    expect(infoEntries[0]).toMatchObject({
      event: 'graphql_request',
      authMode: 'cookie',
      statusCode: 403,
      outcome: 'refused',
      errorCodes: ['ACCESS_SUSPENDED'],
      errorClass: 'public'
    });
    expect(infoEntries[1]).toMatchObject({
      event: 'graphql_request',
      authMode: 'cookie',
      statusCode: 403,
      outcome: 'refused',
      errorCodes: ['CSRF_TOKEN_MISSING'],
      errorClass: 'public'
    });
  });

  it('logs private header-authenticated userId and internal failures at error level with errorId', async () => {
    const app = buildApp();
    await app
      .post('/graphql')
      .set('Host', 'private.local')
      .set('X-Actor-Id', 'actor-uuid-1')
      .set('x-test-scenario', 'header-actor-ok')
      .send({})
      .expect(200);

    expect(Logger.prototype.info).toHaveBeenCalledWith(expect.objectContaining({
      event: 'graphql_request',
      authMode: 'header',
      userId: 'actor-uuid-1',
      operationType: 'query',
      operationName: 'InternalFetch',
      rootFields: ['users'],
      outcome: 'ok'
    }));

    await app
      .post('/graphql')
      .set('Host', 'auth-myapp.dev.constructive.io')
      .set('x-test-scenario', 'internal-500')
      .send({})
      .expect(200);

    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'graphql_request',
      authMode: 'bearer',
      userId: 'user-789',
      operationType: 'mutation',
      operationName: 'SignIn',
      rootFields: ['signIn'],
      outcome: 'failed',
      errorCodes: ['INTERNAL_SERVER_ERROR'],
      errorClass: 'internal',
      errorId: '0123456789abcdef'
    }));
  });

  it('sanitizes unsafe X-Request-Id headers and preserves valid pre-set req.requestId', async () => {
    const app = express();
    app.use((req, _res, next) => {
      if (req.get('x-preset-id')) req.requestId = req.get('x-preset-id');
      next();
    });
    app.use(createRequestLogger({ observabilityEnabled: false }));
    app.post('/graphql', (req, res) => {
      res.status(200).json({ requestId: req.requestId });
    });

    const preset = await supertest(app)
      .post('/graphql')
      .set('x-preset-id', 'already-set-id')
      .send({})
      .expect(200);
    expect(preset.body.requestId).toBe('already-set-id');

    const unsafe = await supertest(app)
      .post('/graphql')
      .set('X-Request-Id', 'user@example.com bad id')
      .send({})
      .expect(200);
    expect(unsafe.body.requestId).not.toContain('user@example.com');
    expect(unsafe.body.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
