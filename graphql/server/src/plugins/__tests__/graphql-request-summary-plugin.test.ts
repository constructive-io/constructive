import type { Request } from 'express';
import { GraphQLError, parse } from 'graphql';

import { formatError } from '../../middleware/format-error';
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
    const { summary, parseFailed } = extractOperationSummaryFromSource(
      'mutation Broken { signUp(password: "secret123"',
      'Broken'
    );
    expect(parseFailed).toBe(true);
    expect(summary).toEqual({ operationName: 'Broken' });
    expect(JSON.stringify(summary)).not.toContain('secret123');
  });
});

describe('GraphqlRequestSummaryPlugin', () => {
  const executeHook = GraphqlRequestSummaryPlugin.grafast!.middleware!.execute as unknown as (
    next: () => Promise<unknown>,
    event: { args: Record<string, unknown> }
  ) => Promise<unknown>;
  const bodyHook = GraphqlRequestSummaryPlugin.grafserv!.middleware!.processGraphQLRequestBody as unknown as (
    next: () => unknown,
    event: { body: unknown; request: { requestContext: Record<string, unknown> } }
  ) => unknown;
  const processRequestHook = GraphqlRequestSummaryPlugin.grafserv!.middleware!.processRequest as unknown as (
    next: () => Promise<unknown>,
    event: { requestDigest: { requestContext: Record<string, unknown> } }
  ) => Promise<unknown>;

  it('records short-circuited execution refusals (e.g. CaptchaPlugin / RequestProtectionPlugin) without parsing response buffers', async () => {
    const req = {} as Request;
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
        // grafserv runs maskPayload -> formatError right after execute.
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
    const req = {} as Request;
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
});
