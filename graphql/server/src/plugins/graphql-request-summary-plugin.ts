import '../middleware/types';

import type { Request } from 'express';
import type { BufferResult, JSONResult } from 'grafserv';
import type { GraphileConfig } from 'graphile-config';
import type { GraphQLError } from 'graphql';

import { isGraphQLPath } from '../errors/graphql-response';
import { getFormattedErrorMeta, normalizeError } from '../middleware/format-error';
import {
  extractOperationSummary,
  extractOperationSummaryFromSource,
  mergeGraphQLSummary,
  recordGraphQLError
} from '../middleware/observability/graphql-summary';

interface RequestExecutionState {
  executed: boolean;
  threw: boolean;
  body?: { query?: unknown; operationName?: unknown };
  executedErrors?: readonly GraphQLError[];
}

interface SerializedErrorExtensions {
  code?: unknown;
  class?: unknown;
  errorId?: unknown;
}

const executionState = new WeakMap<Request, RequestExecutionState>();

const getExpressRequest = (
  requestContext: Partial<Grafast.RequestContext> | undefined
): Request | undefined => (requestContext as { expressv4?: { req?: Request } } | undefined)?.expressv4?.req;

const extractSerializedErrors = (
  result: BufferResult | JSONResult
): Array<{ extensions?: SerializedErrorExtensions }> | undefined => {
  const payload =
    result.type === 'json'
      ? (result.json as { errors?: unknown } | undefined)
      : (() => {
        try {
          return JSON.parse(result.buffer.toString('utf8')) as { errors?: unknown };
        } catch {
          return undefined;
        }
      })();
  return Array.isArray(payload?.errors)
    ? (payload.errors as Array<{ extensions?: SerializedErrorExtensions }>)
    : undefined;
};

const classifyPreExecuteCode = (opts: {
  explicitCode?: string;
  explicitClass?: 'public' | 'internal';
  statusCode: number;
  parseFailed: boolean;
  parsed: boolean;
  executed: boolean;
}): string => {
  if (opts.explicitCode) return opts.explicitCode;
  if (opts.explicitClass === 'internal' || opts.statusCode >= 500) return 'INTERNAL_SERVER_ERROR';
  if (opts.parseFailed) return 'GRAPHQL_PARSE_FAILED';
  if (opts.statusCode === 413) return 'REQUEST_TOO_LARGE';
  if (opts.statusCode === 405) return 'METHOD_NOT_ALLOWED';
  if (opts.statusCode === 406) return 'NOT_ACCEPTABLE';
  if (!opts.executed && opts.parsed) return 'GRAPHQL_VALIDATION_FAILED';
  return 'BAD_USER_INPUT';
};

const recordPreExecuteError = (
  req: Request,
  ext: SerializedErrorExtensions | undefined,
  ctx: { statusCode: number; parseFailed: boolean; parsed: boolean; executed: boolean }
): void => {
  const explicitCode = typeof ext?.code === 'string' ? ext.code : undefined;
  const errorId = typeof ext?.errorId === 'string' ? ext.errorId : undefined;
  const explicitClass =
    ext?.class === 'internal' || errorId
      ? 'internal'
      : ext?.class === 'public'
        ? 'public'
        : undefined;
  const code = classifyPreExecuteCode({ explicitCode, explicitClass, ...ctx });
  const errorClass: 'public' | 'internal' =
    explicitClass ?? (ctx.statusCode >= 500 || code === 'INTERNAL_SERVER_ERROR' ? 'internal' : 'public');
  recordGraphQLError(req, code, errorClass, errorId);
};

/**
 * GraphqlRequestSummaryPlugin — captures PII-safe GraphQL operation metadata
 * (`operationType`, `operationName`, top-level `rootFields`) and error summary
 * (`errorCodes`, `errorClass`, `errorId`) onto `req.graphqlSummary` for
 * `request-logger.ts` to emit one canonical summary line when the response
 * finishes.
 *
 * Normal requests do zero extra parsing: `execute` walks the already-parsed,
 * LRU-cached `args.document` once and `formatError` records formatted metadata
 * in a `WeakMap`. Source parsing and response inspection run only on the rare
 * pre-execute failure path (parse/validation/405/406/413). Non-GraphQL routes
 * (`/graphiql`, `/ruru-static/*`) and WebSocket subscriptions are skipped.
 */
export const GraphqlRequestSummaryPlugin: GraphileConfig.Plugin = {
  name: 'GraphqlRequestSummaryPlugin',
  version: '1.0.0',
  description: 'Captures PII-safe GraphQL operation and error metadata for structured request logging.',

  grafast: {
    middleware: {
      async execute(next, event) {
        const req = getExpressRequest(event.args?.requestContext);
        const state = req ? executionState.get(req) : undefined;
        if (req && event.args?.document) {
          mergeGraphQLSummary(
            req,
            extractOperationSummary(event.args.document, event.args.operationName)
          );
        }
        if (state) state.executed = true;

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
        // WebSocket `onSubscribe` invokes this hook with `event.request === undefined`.
        const req = getExpressRequest(event.request?.requestContext);
        const state = req ? executionState.get(req) : undefined;
        if (state && event.body && typeof event.body === 'object') {
          state.body = event.body as { query?: unknown; operationName?: unknown };
        }
        return next();
      },

      async processRequest(next, event) {
        const req = getExpressRequest(event.requestDigest?.requestContext);
        if (!req || !isGraphQLPath(req)) return next();

        const state: RequestExecutionState = { executed: false, threw: false };
        executionState.set(req, state);
        try {
          const result = await next();
          if (!result) return result;

          const statusCode =
            'statusCode' in result && typeof result.statusCode === 'number'
              ? result.statusCode
              : 200;

          // Happy path: execution completed with zero errors — avoid any parsing.
          if (state.executed && !state.threw && !state.executedErrors?.length && statusCode < 400) {
            return result;
          }

          // Executed errors: read formatted metadata recorded by `formatError` without JSON.parse.
          if (state.executedErrors?.length) {
            for (const err of state.executedErrors) {
              const meta = getFormattedErrorMeta(err);
              const fallback = meta ? undefined : normalizeError(err);
              const errorClass = meta ? meta.errorClass : fallback!.class;
              const code =
                (meta ? meta.code : fallback!.code) ??
                (errorClass === 'internal' ? 'INTERNAL_SERVER_ERROR' : 'BAD_USER_INPUT');
              recordGraphQLError(req, code, errorClass, meta?.errorId);
            }
            return result;
          }

          // Pre-execute failures (parse/validation/405/406/413/bad body) or thrown execute errors.
          let parsed = false;
          let parseFailed = false;
          if (!state.executed && state.body) {
            const extracted = extractOperationSummaryFromSource(
              state.body.query,
              state.body.operationName
            );
            mergeGraphQLSummary(req, extracted.summary);
            parsed = extracted.parsed;
            parseFailed = extracted.parseFailed;
          }

          const ctx = { statusCode, parseFailed, parsed, executed: state.executed };
          if (result.type === 'buffer' || result.type === 'json') {
            for (const err of extractSerializedErrors(result) ?? []) {
              recordPreExecuteError(req, err.extensions, ctx);
            }
          } else if (result.type === 'error') {
            const ext = (result.error as { extensions?: SerializedErrorExtensions } | undefined)?.extensions;
            recordPreExecuteError(req, ext, ctx);
          }

          return result;
        } finally {
          executionState.delete(req);
        }
      }
    }
  }
};
