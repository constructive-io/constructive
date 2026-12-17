import './types';

import { STATUS_CODES } from 'node:http';

import { ConstructiveError, errors } from '@constructive-io/errors';
import { Logger } from '@pgpmjs/logger';
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';

import errorPage50x from '../errors/50x';
import errorPage404Message from '../errors/404-message';
import { isApiError } from '../errors/api-errors';
import { DATABASE_RETRY_AFTER_SECONDS, isDatabaseUnavailableError } from '../errors/database-availability';
import { isGraphQLPath, respondWithGraphQLError } from '../errors/graphql-response';
import { recordRawError } from './observability/graphql-summary';

const log = new Logger('error-handler');

const wantsJson = (req: Request): boolean => {
  const accept = req.get('Accept') || '';
  return accept.includes('application/json')
    || accept.includes('application/graphql-response+json')
    || Boolean(req.is('json'));
};

interface ErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  logLevel: 'warn' | 'error';
  bodyError?: ConstructiveError;
  /** The database could not be reached: answered as a retryable 503. */
  unavailableError?: ConstructiveError;
}

interface BodyParserError extends Error {
  expose?: boolean;
  type?: string;
  status?: number;
  statusCode?: number;
  limit?: number;
}

const getRequestBodyError = (err: BodyParserError): ConstructiveError | undefined => {
  const status = err.statusCode ?? err.status;
  if (err.expose !== true || typeof err.type !== 'string' || !Number.isInteger(status) || status < 400 || status >= 500) {
    return undefined;
  }
  if (err.type === 'entity.too.large' && status === 413) {
    return errors.REQUEST_TOO_LARGE(typeof err.limit === 'number' ? { limit: err.limit } : {});
  }
  if (err.type === 'entity.parse.failed' && status === 400) {
    // JSON.parse errors can include fragments of the request body.
    return errors.BAD_USER_INPUT({}, 'The request body contains invalid JSON.');
  }
  return new ConstructiveError({
    code: 'INVALID_REQUEST_BODY',
    message: STATUS_CODES[status] ?? 'The request body is invalid.',
    errorClass: 'public',
    http: status
  });
};

const isCsrfError = (err: Error): boolean => {
  const code = (err as unknown as { code?: string }).code;
  return typeof code === 'string' && code.startsWith('CSRF_');
};

const categorizeError = (err: Error): ErrorResponse => {
  if (isApiError(err)) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      logLevel: err.statusCode >= 500 ? 'error' : 'warn',
    };
  }
  if (isCsrfError(err)) {
    const code = (err as unknown as { code: string }).code;
    return { statusCode: 403, code, message: err.message, logLevel: 'warn' };
  }
  const bodyError = getRequestBodyError(err);
  if (bodyError) {
    return { statusCode: bodyError.http, code: bodyError.code, message: bodyError.message, logLevel: 'warn', bodyError };
  }
  // The database could not be reached, or dropped the connection. Nothing about
  // the request has to change for a retry to succeed, so it is answered as a
  // retryable 503 with the registered message, never the driver's text.
  if (isDatabaseUnavailableError(err) || /ECONNREFUSED|connection terminated/i.test(err.message ?? '')) {
    const unavailableError = errors.SERVICE_UNAVAILABLE();
    return {
      statusCode: unavailableError.http,
      code: unavailableError.code,
      message: unavailableError.message,
      logLevel: 'warn',
      unavailableError
    };
  }
  if (err.message?.includes('timeout') || err.message?.includes('ETIMEDOUT')) {
    return { statusCode: 504, code: 'GATEWAY_TIMEOUT', message: err.message, logLevel: 'error' };
  }
  return { statusCode: 500, code: 'INTERNAL_ERROR', message: err.message, logLevel: 'error' };
};

const sendResponse = (
  req: Request,
  res: Response,
  { statusCode, code, message, bodyError, unavailableError }: ErrorResponse
): void => {
  if (unavailableError) res.set('Retry-After', String(DATABASE_RETRY_AFTER_SECONDS));
  if (bodyError && isGraphQLPath(req)) {
    respondWithGraphQLError(res, bodyError, { status: statusCode });
  } else if (unavailableError && isGraphQLPath(req)) {
    respondWithGraphQLError(res, unavailableError, { status: statusCode, requestId: req.requestId });
  } else if (wantsJson(req)) {
    if (isGraphQLPath(req)) {
      recordRawError(req, code, statusCode >= 500 ? 'internal' : 'public');
    }
    res.status(statusCode).json({ error: { code, message, requestId: req.requestId } });
  } else {
    if (isGraphQLPath(req)) {
      recordRawError(req, code, statusCode >= 500 ? 'internal' : 'public');
    }
    res.status(statusCode).send(statusCode >= 500 ? errorPage50x : errorPage404Message(message));
  }
};

const logError = (err: Error, req: Request, response: ErrorResponse): void => {
  const { statusCode, code, message, logLevel: level, bodyError, unavailableError } = response;
  const context = {
    requestId: req.requestId,
    path: req.path,
    method: req.method,
    host: req.get('host'),
    databaseId: req.databaseId,
    svcKey: req.svc_key,
    clientIp: req.clientIp,
  };

  if (unavailableError) {
    // One line per request while the database is down. The driver's own text
    // stays in the log; its stack would only repeat the driver's internals.
    log[level]({
      event: 'database_unavailable',
      code,
      statusCode,
      cause: err.message,
      causeCode: (err as Error & { code?: unknown }).code,
      ...context
    });
  } else if (bodyError || isApiError(err)) {
    log[level]({ event: bodyError ? 'request_body_error' : 'api_error', code, statusCode, message, ...context });
  } else {
    log[level]({ event: 'unexpected_error', name: err.name, message: err.message, stack: err.stack, ...context });
  }
};

export const errorHandler: ErrorRequestHandler = (err: Error, req: Request, res: Response, _next: NextFunction): void => {
  if (res.headersSent) {
    log.warn({ event: 'headers_already_sent', requestId: req.requestId, path: req.path, errorMessage: err.message });
    return;
  }

  const response = categorizeError(err);
  logError(err, req, response);
  sendResponse(req, res, response);
};

export const notFoundHandler = (req: Request, res: Response, _next: NextFunction): void => {
  log.warn({ event: 'route_not_found', path: req.path, method: req.method, requestId: req.requestId });

  if (wantsJson(req)) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found', requestId: req.requestId } });
  } else {
    res.status(404).send(errorPage404Message('The requested page was not found'));
  }
};
