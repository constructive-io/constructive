import crypto from 'node:crypto';

import {
  type ErrorContext,
  extractPgErrorFields,
  format,
  parse,
  RAISE_EXCEPTION_SQLSTATE,
  SQLSTATE_TO_CODE
} from '@constructive-io/errors';
import { Logger } from '@pgpmjs/logger';
import { type GraphQLError, type GraphQLFormattedError } from 'graphql';

import { isDatabaseUnavailableError } from '../errors/database-availability';
import { connectionLossOperations } from '../plugins/database-connection-loss-plugin';

const formatErrorLog = new Logger('graphile:formatError');

export interface FormattedErrorMeta {
  code?: string;
  errorClass: 'public' | 'internal';
  errorId?: string;
}

const formattedErrorMeta = new WeakMap<GraphQLError, FormattedErrorMeta>();

export const getFormattedErrorMeta = (error: GraphQLError): FormattedErrorMeta | undefined =>
  formattedErrorMeta.get(error);

export const logInternalError = (error: unknown, label?: string): string => {
  const errorId = crypto.randomBytes(8).toString('hex');
  formatErrorLog.error(`[graphql-error:${errorId}]${label ? ` ${label}` : ''}`, error);
  return errorId;
};

/**
 * An error the GraphQL layer raised about the *request*, before any resolver
 * ran: an unknown input field, a value of the wrong type, a missing required
 * variable. graphql-js reports variable coercion without an `extensions.code`
 * (unlike parse/validation, which carry `GRAPHQL_PARSE_FAILED` /
 * `GRAPHQL_VALIDATION_FAILED`), so code-based classification alone would read
 * it as a server failure instead of the client's own malformed query.
 *
 * A request error is answered before a field is resolved, so it carries no
 * response `path` — every execution error has one. Coercion wraps the inner
 * complaint about the value, so `originalError` may be set, but only ever to
 * another GraphQL-layer error: anything a resolver or the database threw arrives
 * as a foreign error (a pg error, an `Error`). The wrap
 * is recognized by name rather than by `instanceof`, because the error is raised
 * by whichever copy of graphql-js grafast resolved, not by this package's.
 */
const isGraphQLLayerError = (value: unknown): boolean =>
  value == null ||
  ((value as Error).name === 'GraphQLError' &&
    isGraphQLLayerError((value as GraphQLError).originalError));

const isRequestError = (error: GraphQLError): boolean =>
  error.path == null && isGraphQLLayerError((error as { originalError?: unknown }).originalError);

/**
 * A request error's message without the values the request sent. graphql-js
 * writes a variable coercion failure as `Variable "$x" got invalid value <the
 * value> at "<path>"; <inner>`, and a leaf type's inner complaint ends in the
 * value too (`String cannot represent a non string value: <value>`,
 * `Value "<value>" does not exist in "E" enum.`), so a password or API key sent
 * in a malformed input would come back in the answer. The variable, the path and
 * what was wrong stay; the values go.
 */
const withoutInputValues = (error: GraphQLError): string => {
  const inner = error.originalError?.message;
  const message = error.message;
  if (!message.startsWith('Variable "$') || !inner || !message.endsWith(`; ${inner}`)) return message;
  const prefix = message.slice(0, message.length - inner.length - 2);
  const variable = /^Variable "\$[^"]+"/.exec(prefix)?.[0];
  const at = / at "[^"]*"$/.exec(prefix)?.[0] ?? '';
  const complaint = inner
    .replace(/(value): [\s\S]*$/, '$1.')
    .replace(/^Value "[\s\S]*" does not exist in/, 'Value does not exist in');
  return `${variable} got invalid value${at}; ${complaint}`;
};

/** The code a request error carries when graphql-js supplied none. */
const BAD_USER_INPUT = 'BAD_USER_INPUT';

/** The code any other error carries when nothing supplied one. */
const INTERNAL_SERVER_ERROR = 'INTERNAL_SERVER_ERROR';

const GRAPHQL_REQUEST_CODES = new Set([
  'BAD_USER_INPUT',
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED'
]);

const isOperationSelectionError = (error: GraphQLError): boolean =>
  error.originalError == null && (
    error.message === 'Must provide operation name if query contains multiple operations.' ||
    error.message === 'Must provide an operation.' ||
    /^Unknown operation named "[\s\S]*"\.$/.test(error.message)
  );

/**
 * The error @dataplan/pg raises when a delete matches no row the caller may
 * delete: the row does not exist, or row-level security keeps it from them.
 * It is a plain `Error` with no SQLSTATE, and its message names the collection,
 * so without this it is masked as a server failure. NOT_FOUND tells the caller
 * nothing beyond the outcome of their own request.
 */
const NOTHING_DELETED =
  /^No values were deleted in collection '.+' because no values you can delete were found matching these criteria\.$/;

const isNothingDeleted = (error: GraphQLError): boolean => {
  const original = error.originalError;
  return original?.name === 'Error' && NOTHING_DELETED.test(original.message);
};

/**
 * Normalize any GraphQL/database error into a canonical Constructive shape.
 *
 * Database errors surface through Grafast without a populated `extensions.code`
 * (the semantic code lives in the message, and any SQLSTATE/DETAIL lives on the
 * underlying pg error at `originalError`). We parse `originalError` first so we
 * can recover the structured code, then fall back to the GraphQL error itself.
 */
export const normalizeError = (
  error: GraphQLError,
): { code: string | null; context: ErrorContext; class: 'public' | 'internal' } => {
  const original = (error as { originalError?: unknown }).originalError;
  const fromOriginal = original ? parse(original) : null;
  const parsed = fromOriginal?.code ? fromOriginal : parse(error);
  return { code: parsed.code, context: parsed.context, class: parsed.class };
};

const findPostgresError = (error: GraphQLError) => {
  const pending: unknown[] = [error];
  const seen = new Set<object>();
  let raised: object | undefined;
  for (const candidate of pending) {
    if (!candidate || typeof candidate !== 'object' || seen.has(candidate)) continue;
    seen.add(candidate);
    const sqlState = extractPgErrorFields(candidate)?.code;
    if (sqlState === RAISE_EXCEPTION_SQLSTATE) {
      raised ??= candidate;
    } else if (sqlState && /^[A-Z0-9]{5}$/.test(sqlState)) {
      return { sqlState };
    }
    const { originalError, cause } = candidate as { originalError?: unknown; cause?: unknown };
    pending.push(originalError, cause);
  }
  return raised ? { raised } : {};
};

export const formatError = (error: GraphQLError): GraphQLFormattedError => {
  if (isDatabaseUnavailableError(error)) {
    const operation = connectionLossOperations.get(error);
    const outcomeUnknown = operation === 'mutation';
    const code = outcomeUnknown ? 'MUTATION_OUTCOME_UNKNOWN' : 'DATABASE_CONNECTION_LOST';
    const errorId = logInternalError(error);
    formattedErrorMeta.set(error, { code, errorClass: 'internal', errorId });
    return {
      message: outcomeUnknown
        ? 'The database connection was lost. The outcome of the mutation is unknown.'
        : 'The database connection was lost.',
      ...(error.locations ? { locations: error.locations } : {}),
      ...(error.path ? { path: error.path } : {}),
      extensions: {
        code,
        class: 'public',
        retryable: operation === 'query',
        errorId
      }
    };
  }
  const { sqlState, raised } = findPostgresError(error);
  const applicationError = raised ? parse(raised) : undefined;
  const { code, context, class: errorClass } = applicationError ?? normalizeError(error);
  const nativeCode = sqlState
    ? SQLSTATE_TO_CODE[sqlState]
    : !raised && isNothingDeleted(error) ? 'NOT_FOUND' : undefined;
  const requestError = !sqlState && !applicationError && isRequestError(error) &&
    (code ? GRAPHQL_REQUEST_CODES.has(code) : Boolean(error.locations?.length) || isOperationSelectionError(error));
  const internal = !nativeCode && !requestError && (Boolean(sqlState) || !code || errorClass === 'internal');

  const extensions: Record<string, unknown> = sqlState || nativeCode || applicationError || internal
    ? {}
    : { ...error.extensions };
  let message = error.message;

  if (nativeCode) {
    message = format(nativeCode);
    extensions.code = nativeCode;
    extensions.class = 'public';
  } else if (applicationError) {
    message = applicationError.rawMessage;
    if (code) extensions.code = code;
    extensions.class = errorClass;
    if (Object.keys(context).length > 0) extensions.context = context;
  } else if (requestError) {
    message = withoutInputValues(error);
    extensions.code = code ?? BAD_USER_INPUT;
  } else if (code && !internal) {
    extensions.code = code;
    extensions.class = errorClass;
    if (Object.keys(context).length > 0) {
      extensions.context = context;
    }
  }

  if (internal) {
    if (!applicationError) {
      message = format('UNKNOWN_ERROR');
      extensions.code = (sqlState ? error.extensions?.code : code) ?? INTERNAL_SERVER_ERROR;
      extensions.class = 'internal';
    }
    extensions.errorId = logInternalError(error);
  }

  formattedErrorMeta.set(error, {
    code: typeof extensions.code === 'string' ? extensions.code : undefined,
    errorClass: internal ? 'internal' : 'public',
    errorId: typeof extensions.errorId === 'string' ? extensions.errorId : undefined
  });

  // grafserv strips originalError before serializing to the client.
  return {
    message,
    ...(error.locations ? { locations: error.locations } : {}),
    ...(error.path ? { path: error.path } : {}),
    extensions
  };
};
