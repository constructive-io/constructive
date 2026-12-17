import type { Request } from 'express';
import { GraphQLError, parse } from 'graphql';

import { formatError } from '../../middleware/format-error';
import * as graphqlSummary from '../../middleware/observability/graphql-summary';
import {
  extractOperationSummary,
  extractOperationSummaryFromSource,
  sanitizeOperationName
} from '../../middleware/observability/graphql-summary';
import { GraphqlRequestSummaryPlugin } from '../graphql-request-summary-plugin';

describe('graphql-summary extraction and sanitization', () => {
  it('extracts operationType, operationName, and unique rootFields across fragments without leaking args', () => {
    const doc = parse(`
      fragment ExtraFields on Mutation {
        verifyEmail(input: { token: "secret-token" }) { result }
        signIn(input: { email: "a@b.com", password: "secret" }) { result { accessToken } }
      }
      mutation AuthFlow {
        signUp(input: { email: "user@example.com", password: "SuperSecretPassword" }) { result { accessToken } }
        ... on Mutation {
          ...ExtraFields
        }
      }
    `);

    const summary = extractOperationSummary(doc, 'AuthFlow');
    expect(summary).toEqual({
      operationType: 'mutation',
      operationName: 'AuthFlow',
      rootFields: ['signUp', 'verifyEmail', 'signIn']
    });
    expect(JSON.stringify(summary)).not.toContain('SuperSecretPassword');
    expect(JSON.stringify(summary)).not.toContain('secret-token');
    expect(JSON.stringify(summary)).not.toContain('user@example.com');
  });

  it('rejects non-identifier operationName values so arbitrary strings or PII are never logged', () => {
    expect(sanitizeOperationName('SignUp')).toBe('SignUp');
    expect(sanitizeOperationName('user@example.com')).toBeUndefined();
    expect(sanitizeOperationName('SignUp with spaces')).toBeUndefined();
    expect(sanitizeOperationName('123InvalidStart')).toBeUndefined();
    expect(sanitizeOperationName('A'.repeat(200))).toBeUndefined();
  });

  it('marks syntax errors as parseFailed without retaining raw query source', () => {
    const { summary, parsed, parseFailed } = extractOperationSummaryFromSource(
      'mutation Broken { signUp(password: "secret123"',
      'Broken'
    );
    expect(parsed).toBe(false);
    expect(parseFailed).toBe(true);
    expect(summary).toEqual({ operationName: 'Broken' });
    expect(JSON.stringify(summary)).not.toContain('secret123');
  });
});

describe('GraphqlRequestSummaryPlugin', () => {
  const executeHook = GraphqlRequestSummaryPlugin.grafast!.middleware!.execute as unknown as (
    next: () => Promise<unknown>,
    event: { args?: Record<string, unknown> }
  ) => Promise<unknown>;
  const bodyHook = GraphqlRequestSummaryPlugin.grafserv!.middleware!.processGraphQLRequestBody as unknown as (
    next: () => unknown,
    event: { body: unknown; request?: { requestContext?: Record<string, unknown> }; graphqlWsContext?: unknown }
  ) => unknown;
  const processRequestHook = GraphqlRequestSummaryPlugin.grafserv!.middleware!.processRequest as unknown as (
    next: () => Promise<unknown>,
    event: { requestDigest?: { requestContext?: Record<string, unknown> } }
  ) => Promise<unknown>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('handles WebSocket processGraphQLRequestBody calls where event.request is undefined', () => {
    const next = jest.fn(() => 'ws-ok');
    const out = bodyHook(next, {
      body: { query: 'subscription { pulse }' },
      request: undefined,
      graphqlWsContext: { extra: {} }
    });
    expect(out).toBe('ws-ok');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('ignores non-GraphQL paths like /graphiql HTML and /ruru-static assets without JSON.parse', async () => {
    const jsonSpy = jest.spyOn(JSON, 'parse');
    for (const reqPath of ['/graphiql', '/ruru-static/app.js']) {
      const req = { path: reqPath } as Request;
      const requestContext = { expressv4: { req } };
      await processRequestHook(
        async () => ({
          type: 'buffer',
          statusCode: 200,
          headers: { 'content-type': 'text/html' },
          buffer: Buffer.from('<!doctype html><html></html>')
        }),
        { requestDigest: { requestContext } }
      );
      expect(req.graphqlSummary).toBeUndefined();
    }
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it('executes the happy path with zero source parsing or JSON.parse() calls', async () => {
    const doc = parse('mutation SignIn { signIn(input: { email: "a@b.com", password: "pw" }) { result { accessToken } } }');
    const sourceParseSpy = jest.spyOn(graphqlSummary, 'extractOperationSummaryFromSource');
    const astWalkSpy = jest.spyOn(graphqlSummary, 'extractOperationSummary');
    const jsonSpy = jest.spyOn(JSON, 'parse');
    const req = { path: '/graphql' } as Request;
    const requestContext = { expressv4: { req } };

    await processRequestHook(
      async () => {
        bodyHook(() => undefined, {
          body: { query: 'INVALID SYNTAX IF PARSED {{{', operationName: 'SignIn' },
          request: { requestContext }
        });
        await executeHook(
          async () => ({ data: { signIn: { result: { accessToken: 'tok' } } } }),
          { args: { document: doc, operationName: 'SignIn', requestContext } }
        );
        return { type: 'buffer', statusCode: 200, headers: {}, buffer: Buffer.from('not-parsed') };
      },
      { requestDigest: { requestContext } }
    );

    expect(sourceParseSpy).not.toHaveBeenCalled();
    expect(astWalkSpy).toHaveBeenCalledTimes(1);
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(req.graphqlSummary).toEqual({
      operationType: 'mutation',
      operationName: 'SignIn',
      rootFields: ['signIn']
    });
  });

  it('records short-circuited execution refusals (e.g. CaptchaPlugin / RequestProtectionPlugin) without parsing response buffers', async () => {
    const req = { path: '/graphql' } as Request;
    const requestContext = { expressv4: { req } };
    const doc = parse('mutation SignUp { signUp(input: { email: "a@b.com", password: "pw" }) { result { accessToken } } }');
    const captchaErr = new GraphQLError('CAPTCHA required', {
      extensions: { code: 'CAPTCHA_REQUIRED', class: 'public', http: 400 }
    });

    await processRequestHook(
      async () => {
        await executeHook(
          async () => ({ errors: [captchaErr] }),
          { args: { document: doc, operationName: 'SignUp', requestContext } }
        );
        formatError(captchaErr);
        return { type: 'buffer', statusCode: 200, headers: {}, buffer: Buffer.from('not-json-to-prove-no-reparse') };
      },
      { requestDigest: { requestContext } }
    );

    expect(req.graphqlSummary).toEqual({
      operationType: 'mutation',
      operationName: 'SignUp',
      rootFields: ['signUp'],
      errorCodes: ['CAPTCHA_REQUIRED'],
      errorClass: 'public'
    });
  });

  it('classifies pre-execute syntax errors as GRAPHQL_PARSE_FAILED (public)', async () => {
    const req = { path: '/graphql' } as Request;
    const requestContext = { expressv4: { req } };

    await processRequestHook(
      async () => {
        bodyHook(() => undefined, {
          body: { query: 'mutation { signUp(', operationName: 'BadSyntax' },
          request: { requestContext }
        });
        return {
          type: 'buffer',
          statusCode: 400,
          headers: {},
          buffer: Buffer.from(JSON.stringify({ errors: [{ message: 'Syntax Error: Expected Name, found <EOF>.' }] }))
        };
      },
      { requestDigest: { requestContext } }
    );

    expect(req.graphqlSummary).toEqual({
      operationName: 'BadSyntax',
      errorCodes: ['GRAPHQL_PARSE_FAILED'],
      errorClass: 'public'
    });
  });

  it('classifies multi-op and fragment-only pre-execute validation errors as GRAPHQL_VALIDATION_FAILED', async () => {
    for (const query of [
      'mutation A { nope } mutation B { alsoNope }',
      'fragment OnlyFrag on Query { nope }'
    ]) {
      const req = { path: '/graphql' } as Request;
      const requestContext = { expressv4: { req } };

      await processRequestHook(
        async () => {
          bodyHook(() => undefined, {
            body: { query },
            request: { requestContext }
          });
          return {
            type: 'buffer',
            statusCode: 200,
            headers: {},
            buffer: Buffer.from(JSON.stringify({ errors: [{ message: 'Cannot query field "nope".' }] }))
          };
        },
        { requestDigest: { requestContext } }
      );

      expect(req.graphqlSummary).toEqual({
        errorCodes: ['GRAPHQL_VALIDATION_FAILED'],
        errorClass: 'public'
      });
    }
  });

  it('maps Grafserv 413 to REQUEST_TOO_LARGE and preserves result.error.extensions.code', async () => {
    const oversizedReq = { path: '/graphql' } as Request;
    await processRequestHook(
      async () => ({
        type: 'error',
        statusCode: 413,
        headers: {},
        error: Object.assign(new Error('Body too large'), { statusCode: 413 })
      }),
      { requestDigest: { requestContext: { expressv4: { req: oversizedReq } } } }
    );
    expect(oversizedReq.graphqlSummary).toEqual({
      errorCodes: ['REQUEST_TOO_LARGE'],
      errorClass: 'public'
    });

    const codedErrReq = { path: '/graphql' } as Request;
    await processRequestHook(
      async () => ({
        type: 'error',
        statusCode: 400,
        headers: {},
        error: Object.assign(new Error('Persisted query missing'), {
          extensions: { code: 'PERSISTED_QUERY_NOT_FOUND', class: 'public' }
        })
      }),
      { requestDigest: { requestContext: { expressv4: { req: codedErrReq } } } }
    );
    expect(codedErrReq.graphqlSummary).toEqual({
      errorCodes: ['PERSISTED_QUERY_NOT_FOUND'],
      errorClass: 'public'
    });
  });
});
