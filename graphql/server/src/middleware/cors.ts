import './types'; // for Request type

import corsPlugin from 'cors';
import type { Request, RequestHandler } from 'express';

const isConfiguredOrigin = (origin: string, req: Request, fallback?: string): boolean =>
  (fallback !== '*' && origin === fallback) || (req.api?.corsOrigins?.includes(origin) ?? false);

export const isAllowedCsrfOrigin = (req: Request, fallbackOrigin?: string): boolean => {
  const origin = req.get('Origin');
  if (!origin) return false;

  try {
    const url = new URL(origin);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) return false;
    if (isConfiguredOrigin(origin, req, fallbackOrigin?.trim())) return true;

    const host = req.get('Host');
    return Boolean(host && origin === new URL(`${req.protocol}://${host}`).origin);
  } catch {
    return false;
  }
};

/**
 * CORS for the routed API, decided against `req.api`, the API the request's
 * host resolved to. Mount it both before and after the `api` middleware:
 * before routing `req.api` is unset, so only the fallback origin is allowed,
 * which keeps routing 404/500 responses readable for the platform origin.
 *
 * An origin is allowed, with credentials, when it is exactly:
 *  - one of the routed API's typed `cors_settings` origins (`req.api.corsOrigins`,
 *    the API row first and the database default otherwise), or
 *  - the global fallback origin (`server.origin`), the platform's own origin.
 *    A fallback of `*` reflects any origin.
 *
 * Every other origin, localhost included, gets no CORS headers.
 */
export const cors = (fallbackOrigin?: string): RequestHandler => {
  const fallback = fallbackOrigin?.trim();

  const isAllowed = (origin: string | undefined, req: Request): boolean => {
    if (fallback === '*') return true;
    if (!origin) return false;
    return isConfiguredOrigin(origin, req, fallback);
  };

  return (req, res, next) =>
    corsPlugin({
      origin: (origin, callback) => callback(null, isAllowed(origin, req)),
      credentials: true,
      exposedHeaders: ['Retry-After'],
      optionsSuccessStatus: 200
    })(req, res, next);
};
