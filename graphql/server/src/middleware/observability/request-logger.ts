import '../types';

import { Logger } from '@pgpmjs/logger';
import { randomUUID } from 'crypto';
import type { RequestHandler } from 'express';

import { routedHostOf } from '../../captcha/providers';
import { isGraphQLPath } from '../../errors/graphql-response';
import type { RequestAuthMode } from '../types';

const log = new Logger('server');
const SAFE_REQUEST_ID = /^[a-zA-Z0-9\-_]{1,128}$/;

/** Retryable or throttled refusals logged at `warn` (vs `info` for ordinary client/public refusals). */
const RETRYABLE_REFUSAL_CODES = new Set([
  'SCHEMA_BUILD_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'RATE_LIMITED',
  'CONCURRENCY_LIMIT_REACHED'
]);

interface RequestLoggerOptions {
  observabilityEnabled: boolean;
}

export const createRequestLogger = ({ observabilityEnabled }: RequestLoggerOptions): RequestHandler => {
  return (req, res, next) => {
    const existingRequestId =
      typeof req.requestId === 'string' && SAFE_REQUEST_ID.test(req.requestId)
        ? req.requestId
        : undefined;
    const headerRequestId = req.header('x-request-id');
    const reqId =
      existingRequestId ??
      (headerRequestId && SAFE_REQUEST_ID.test(headerRequestId) ? headerRequestId : undefined) ??
      randomUUID();
    const start = process.hrtime.bigint();
    let finished = false;

    req.requestId = reqId;

    const host = routedHostOf(req) || req.hostname || 'unknown';
    const ip = req.clientIp ?? req.ip ?? 'unknown';

    log.debug(`[${reqId}] -> ${req.method} ${req.originalUrl} host=${host} ip=${ip}`);

    res.on('finish', () => {
      finished = true;
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const apiInfo = req.api
        ? `databaseId=${req.api.databaseId ?? 'none'} schemas=${req.api.schema?.join(',') || 'none'}`
        : 'api=unresolved';
      const hasAuthenticatedUser = Boolean(req.token?.user_id);
      const authInfo = hasAuthenticatedUser ? 'auth=token' : 'auth=anon';
      const svcInfo = req.svc_key ? `svc=${req.svc_key}` : 'svc=unset';

      log.debug(
        `[${reqId}] <- ${res.statusCode} ${req.method} ${req.originalUrl} (${durationMs.toFixed(
          1,
        )} ms) ${apiInfo} ${svcInfo} ${authInfo}`,
      );

      // Emit one canonical PII-safe summary per GraphQL request (skipping CORS preflight).
      if (isGraphQLPath(req) && req.method !== 'OPTIONS') {
        const summary = req.graphqlSummary;
        const statusCode = res.statusCode;
        const authMode: RequestAuthMode =
          req.authMode ?? (hasAuthenticatedUser ? 'bearer' : 'anonymous');
        const userId =
          req.token?.user_id ??
          (authMode === 'header' ? req.get('X-Actor-Id') || undefined : undefined);

        const isInternal =
          summary?.errorClass === 'internal' ||
          (statusCode >= 500 && statusCode !== 503);
        const isRetryableRefusal =
          !isInternal &&
          (statusCode === 503 ||
            statusCode === 429 ||
            Boolean(summary?.errorCodes?.some((code) => RETRYABLE_REFUSAL_CODES.has(code))));
        const isPublicRefusal =
          !isInternal &&
          !isRetryableRefusal &&
          (Boolean(summary?.errorCodes?.length) || statusCode >= 400);

        const level: 'info' | 'warn' | 'error' = isInternal
          ? 'error'
          : isRetryableRefusal
            ? 'warn'
            : 'info';
        const outcome: 'ok' | 'refused' | 'failed' = isInternal
          ? 'failed'
          : isRetryableRefusal || isPublicRefusal
            ? 'refused'
            : 'ok';
        const errorClass: 'public' | 'internal' | undefined = isInternal
          ? 'internal'
          : isRetryableRefusal || isPublicRefusal
            ? (summary?.errorClass ?? 'public')
            : undefined;

        const databaseId = req.api?.databaseId ?? req.databaseId;
        const entry: Record<string, unknown> = {
          event: 'graphql_request',
          requestId: reqId,
          host,
          ...(databaseId ? { databaseId } : {}),
          ...(req.api?.apiId ? { apiId: req.api.apiId } : {}),
          ...(req.api?.schema?.length ? { schemas: req.api.schema } : {}),
          authMode,
          ...(userId ? { userId } : {}),
          ...(summary?.operationType ? { operationType: summary.operationType } : {}),
          ...(summary?.operationName ? { operationName: summary.operationName } : {}),
          ...(summary?.rootFields?.length ? { rootFields: summary.rootFields } : {}),
          statusCode,
          durationMs: Math.round(durationMs * 10) / 10,
          outcome,
          ...(summary?.errorCodes?.length ? { errorCodes: summary.errorCodes } : {}),
          ...(errorClass ? { errorClass } : {}),
          ...(summary?.errorId ? { errorId: summary.errorId } : {})
        };

        log[level](entry);
      }
    });

    if (observabilityEnabled) {
      res.on('close', () => {
        if (finished) {
          return;
        }

        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const apiInfo = req.api
          ? `databaseId=${req.api.databaseId ?? 'none'} schemas=${req.api.schema?.join(',') || 'none'}`
          : 'api=unresolved';

        log.warn(
          `[${reqId}] connection closed before response completed ` +
            `${req.method} ${req.originalUrl} (${durationMs.toFixed(1)} ms) ${apiInfo}`,
        );
      });
    }

    next();
  };
};
