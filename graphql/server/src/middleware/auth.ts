import './types'; // for Request type

import { type ConstructiveError, errors } from '@constructive-io/errors';
import { getNodeEnv } from '@pgpmjs/env';
import { Logger } from '@pgpmjs/logger';
import { PgpmOptions } from '@pgpmjs/types';
import { NextFunction, Request, RequestHandler, Response } from 'express';
import pgQueryContext from 'pg-query-context';

import { DATABASE_RETRY_AFTER_SECONDS, isDatabaseUnavailableError } from '../errors/database-availability';
import { respondWithError } from '../errors/graphql-response';

const log = new Logger('auth');
const isDev = () => getNodeEnv() === 'development';

/** Default cookie name for session tokens. */
const SESSION_COOKIE_NAME = 'constructive_session';

/** Cookie name for trusted device tracking. */
const DEVICE_TOKEN_COOKIE_NAME = 'constructive_device_token';

/**
 * Extract a named cookie value from the raw Cookie header.
 * Avoids pulling in cookie-parser as a dependency.
 */
const parseCookieToken = (req: Request, cookieName: string): string | undefined => {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const match = header.split(';').find((c) => c.trim().startsWith(`${cookieName}=`));
  return match ? decodeURIComponent(match.split('=')[1].trim()) : undefined;
};

/**
 * The Bearer token `authenticate` would use, or undefined when it would fall
 * back to the session cookie (no header, another scheme, or an empty token).
 */
export const getBearerToken = (req: Request): string | undefined => {
  const [authType, authToken] = (req.headers.authorization ?? '').split(' ');
  return authType?.toLowerCase() === 'bearer' && authToken ? authToken : undefined;
};

export const authenticateRequest = async (
  req: Request,
  opts: PgpmOptions
): Promise<{ error: ConstructiveError; status?: number; headers?: Record<string, string>; requestId?: string } | undefined> => {
  const api = req.api;
  log.info(`[auth] middleware called, api=${api ? 'present' : 'missing'}`);
  if (!api) {
    throw new Error('Missing API info');
  }

  const pool = api.tenantPool;
  const rlsModule = api.rlsModule;

  log.info(
    `[auth] rlsModule=${rlsModule ? 'present' : 'missing'}, ` +
        `authenticate=${rlsModule?.authenticate ?? 'none'}, ` +
        `authenticateStrict=${rlsModule?.authenticateStrict ?? 'none'}, ` +
        `privateSchema=${rlsModule?.privateSchema?.schemaName ?? 'none'}`
  );

  if (
    opts.server?.strictAuth &&
      !(rlsModule?.authenticateStrict && rlsModule.privateSchema?.schemaName)
  ) {
    log.error(`[auth] strictAuth is on but API ${api.apiId ?? 'unknown'} has no authenticateStrict; refusing`);
    return { error: errors.STRICT_AUTH_UNAVAILABLE(), status: 503 };
  }

  if (!rlsModule) {
    log.info('[auth] No RLS module configured, skipping auth');
    return;
  }

  const authFn = opts.server?.strictAuth
    ? rlsModule.authenticateStrict
    : rlsModule.authenticate;

  log.info(
    `[auth] strictAuth=${opts.server?.strictAuth ?? false}, authFn=${authFn ?? 'none'}`
  );

  if (authFn && rlsModule.privateSchema.schemaName) {
    const { authorization = '' } = req.headers;
    const [authType] = authorization.split(' ');
    const bearerToken = getBearerToken(req);
    let token: any = {};

    log.info(
      `[auth] authorization header present=${!!authorization}, ` +
          `authType=${authType ?? 'none'}, hasToken=${!!bearerToken}`
    );

    // Resolve the credential: prefer Bearer header, fall back to session cookie
    const cookieToken = parseCookieToken(req, SESSION_COOKIE_NAME);
    const effectiveToken = bearerToken ?? cookieToken;
    const tokenSource = bearerToken ? 'bearer' : (cookieToken ? 'cookie' : 'none');

    if (effectiveToken) {
      log.info(`[auth] Processing ${tokenSource} authentication`);
      const context: Record<string, any> = {
        'jwt.claims.ip_address': req.clientIp,
      };

      if (req.get('origin')) {
        context['jwt.claims.origin'] = req.get('origin');
      }
      if (req.get('User-Agent')) {
        context['jwt.claims.user_agent'] = req.get('User-Agent');
      }

      const authQuery = `SELECT * FROM "${rlsModule.privateSchema.schemaName}"."${authFn}"($1)`;
      log.info(`[auth] Executing auth query: ${authQuery}`);

      try {
        const result = await pgQueryContext({
          client: pool,
          context,
          query: authQuery,
          variables: [effectiveToken],
        });

        log.info(`[auth] Query result: rowCount=${result?.rowCount}`);

        if (result?.rowCount === 0) {
          log.info('[auth] No rows returned, returning UNAUTHENTICATED');
          return { error: errors.UNAUTHENTICATED() };
        }

        token = result.rows[0];
        log.info(`[auth] Auth success: role=${token.role}, user_id=${token.user_id}`);
      } catch (e: any) {
        if (isDatabaseUnavailableError(e)) {
          log.warn({
            event: 'database_unavailable',
            cause: e.message,
            causeCode: (e as { code?: unknown }).code,
            requestId: req.requestId
          });
          return {
            error: errors.SERVICE_UNAVAILABLE(),
            status: 503,
            headers: { 'Retry-After': String(DATABASE_RETRY_AFTER_SECONDS) },
            requestId: req.requestId
          };
        }
        log.error('[auth] Auth error:', e.message);
        return { error: errors.INTERNAL_FAILURE({
          details: isDev() ? e.message : 'authentication failed',
        }) };
      }
    } else {
      log.info('[auth] No credential provided (no bearer token or session cookie), using anonymous auth');
    }

    req.token = token;
  } else {
    log.info(
      `[auth] Skipping auth: authFn=${authFn ?? 'none'}, ` +
          `privateSchema=${rlsModule.privateSchema?.schemaName ?? 'none'}`
    );
  }

  // Read device token cookie for trusted device tracking
  const deviceToken = parseCookieToken(req, DEVICE_TOKEN_COOKIE_NAME);
  if (deviceToken) {
    req.deviceToken = deviceToken;
    log.info('[auth] Device token cookie present');
  }

};

export const createAuthenticateMiddleware = (opts: PgpmOptions): RequestHandler => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.api) {
      res.status(500).send('Missing API info');
      return;
    }
    const failure = await authenticateRequest(req, opts);
    if (failure) {
      respondWithError(req, res, failure.error, {
        status: failure.status,
        headers: failure.headers,
        requestId: failure.requestId
      });
      return;
    }
    next();
  };
};
