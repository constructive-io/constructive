import '../middleware/types';

import type { Request } from 'express';
import type { BufferResult, JSONResult } from 'grafserv';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLError } from 'graphql';

import { getFormattedErrorMeta, normalizeError } from '../middleware/format-error';
import {
  extractOperationSummary,
  extractOperationSummaryFromSource,
  mergeGraphQLSummary,
  recordRawError
} from '../middleware/observability/graphql-summary';

interface RequestExecutionState {
  executed: boolean;
  threw: boolean;
  parseFailed: boolean;
  executedErrors?: readonly GraphQLError[];
}

interface SerializedGraphQLError {
  extensions?: {
    code?: unknown;
    class?: unknown;
    errorId?: unknown;
  };
}

const executionState = new WeakMap<Request, RequestExecutionState>();

const getState = (req: Request): RequestExecutionState => {
  let state = executionState.get(req);
  if (!state) {
    state = { executed: false, threw: false, parseFailed: false };
    executionState.set(req, state);
  }
  return state;
};

const getExpressRequest = (
  requestContext: Partial<Grafast.RequestContext> | undefined
): Request | undefined => (requestContext as { expressv4?: { req?: Request } } | undefined)?.expressv4?.req;

const extractSerializedErrors = (
  result: BufferResult | JSONResult
): SerializedGraphQLError[] | undefined => {
  if (result.type === 'json') {
    const payload = result.json as { errors?: unknown } | undefined;
    return Array.isArray(payload?.errors) ? (payload.errors as SerializedGraphQLError[]) : undefined;
  }
  try {
    const payload = JSON.parse(result.buffer.toString('utf8')) as { errors?: unknown };
    return Array.isArray(payload?.errors) ? (payload.errors as SerializedGraphQLError[]) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * GraphqlRequestSummaryPlugin — captures PII-safe GraphQL operation metadata
 * (`operationType`, `operationName`, top-level `rootFields`) and error summary
 * (`errorCodes`, `errorClass`, `errorId`) onto `req.graphqlSummary` for
 * `request-logger.ts` to emit one canonical summary line when the response
 * finishes.
 *
 * Registered before `RequestProtectionPlugin` and `CaptchaPlugin` so their
 * short-circuited execution refusals are observed too. Never reads or retains
 * variables, arguments, headers, or raw query text.
 */
export const GraphqlRequestSummaryPlugin: GraphileConfig.Plugin = {
  name: 'GraphqlRequestSummaryPlugin',
  version: '1.0.0',
  description: 'Captures PII-safe GraphQL operation and error metadata for structured request logging.',

  grafast: {
    middleware: {
      async execute(next, event) {
        const req = getExpressRequest(event.args.requestContext);
        const state = req ? getState(req) : undefined;
        if (req) {
          if (event.args.document) {
            mergeGraphQLSummary(
              req,
              extractOperationSummary(event.args.document, event.args.operationName)
            );
          }
          if (state) state.executed = true;
        }

        try {
          const result = await next();
          if (state && result && !(Symbol.asyncIterator in result) && result.errors?.length) {
            state.executedErrors = result.errors;
          }
          return result;
        } catch (err) {
          if (state) state.threw = true;
          throw err;
        }
      }
    }
  },

  grafserv: {
    middleware: {
      processGraphQLRequestBody(next, event) {
        const req = getExpressRequest(event.request.requestContext);
        if (req && event.body && typeof event.body === 'object') {
          const body = event.body as { query?: unknown; operationName?: unknown };
          const { summary, parseFailed } = extractOperationSummaryFromSource(
            body.query,
            body.operationName
          );
          mergeGraphQLSummary(req, summary);
          getState(req).parseFailed = parseFailed;
        }
        return next();
      },

      async processRequest(next, event) {
        const result = await next();
        const req = getExpressRequest(event.requestDigest.requestContext);
        if (!req || !result) return result;

        const state = executionState.get(req);
        const statusCode = 'statusCode' in result && typeof result.statusCode === 'number'
          ? result.statusCode
          : 200;

        // Happy path: execution completed with zero errors — avoid parsing any response body.
        if (state?.executed && !state.threw && !state.executedErrors?.length && statusCode < 400) {
          return result;
        }

        // Executed errors: read formatted metadata recorded by `formatError` without JSON.parse.
        if (state?.executedErrors?.length) {
          for (const err of state.executedErrors) {
            const meta = getFormattedErrorMeta(err);
            if (meta) {
              recordRawError(
                req,
                meta.code ?? (meta.errorClass === 'internal' ? 'INTERNAL_SERVER_ERROR' : 'BAD_USER_INPUT'),
                meta.errorClass,
                meta.errorId
              );
            } else {
              const normalized = normalizeError(err);
              recordRawError(
                req,
                normalized.code ?? (normalized.class === 'internal' ? 'INTERNAL_SERVER_ERROR' : 'BAD_USER_INPUT'),
                normalized.class
              );
            }
          }
          return result;
        }

        // Pre-execute failures (parse/validation, 405, 406, bad body) or thrown execute errors.
        if (result.type === 'buffer' || result.type === 'json') {
          const errors = extractSerializedErrors(result);
          if (errors?.length) {
            for (const err of errors) {
              const ext = err.extensions;
              const explicitCode = typeof ext?.code === 'string' ? ext.code : undefined;
              const errorId = typeof ext?.errorId === 'string' ? ext.errorId : undefined;
              const explicitClass =
                ext?.class === 'internal' || errorId
                  ? 'internal'
                  : ext?.class === 'public'
                    ? 'public'
                    : undefined;

              let code = explicitCode;
              if (!code) {
                if (explicitClass === 'internal' || statusCode >= 500) {
                  code = 'INTERNAL_SERVER_ERROR';
                } else if (state?.parseFailed) {
                  code = 'GRAPHQL_PARSE_FAILED';
                } else if (statusCode === 405) {
                  code = 'METHOD_NOT_ALLOWED';
                } else if (statusCode === 406) {
                  code = 'NOT_ACCEPTABLE';
                } else if (
                  !state?.executed &&
                  (req.graphqlSummary?.operationType || req.graphqlSummary?.rootFields?.length)
                ) {
                  code = 'GRAPHQL_VALIDATION_FAILED';
                } else {
                  code = 'BAD_USER_INPUT';
                }
              }

              const errorClass: 'public' | 'internal' =
                explicitClass ?? (statusCode >= 500 || code === 'INTERNAL_SERVER_ERROR' ? 'internal' : 'public');

              recordRawError(req, code, errorClass, errorId);
            }
          }
        } else if (result.type === 'error') {
          const errClass: 'public' | 'internal' = statusCode >= 500 ? 'internal' : 'public';
          recordRawError(req, statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_USER_INPUT', errClass);
        }

        return result;
      }
    }
  }
};
