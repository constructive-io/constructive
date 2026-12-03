/**
 * pg-settings — Build pgSettings from resolved API + auth token
 *
 * pgSettings are key-value pairs passed to PostgreSQL via SET LOCAL
 * within each transaction. They carry the JWT claims, role, database_id,
 * and request_id so that RLS policies and SQL functions can reference
 * the current user context via `current_setting('jwt.claims.user_id')`.
 *
 * This module extracts the pgSettings construction so it's reusable
 * across the PostGraphile server, LLM sidecar, or any Express service.
 */

import type { ApiStructure, ConstructiveAPIToken } from './types';

/** The `access_level` of a credential that may only read. */
export const READ_ONLY_ACCESS_LEVEL = 'read_only';

/** Whether the request's credential may only read. */
export function isReadOnlyCredential(
  token: Pick<ConstructiveAPIToken, 'access_level'> | null | undefined
): boolean {
  return token?.access_level === READ_ONLY_ACCESS_LEVEL;
}

/**
 * The setting that makes a read_only credential's transaction read-only, or
 * nothing for any other credential.
 *
 * pgSettings are applied with `set_config(..., true)` inside the transaction
 * they govern, so this must be `transaction_read_only`:
 * `default_transaction_read_only` only affects transactions that start later,
 * which left a read_only credential able to write.
 */
export function readOnlyPgSettings(
  token: Pick<ConstructiveAPIToken, 'access_level'> | null | undefined
): Record<string, string> {
  return isReadOnlyCredential(token) ? { transaction_read_only: 'on' } : {};
}

/**
 * The request's pgSettings for a write the server makes on its own account
 * under the request's claims (e.g. recording a refusal), which the caller's
 * read-only credential must not block.
 */
export function withoutReadOnly(settings: Record<string, string>): Record<string, string> {
  const rest = { ...settings };
  delete rest.transaction_read_only;
  return rest;
}

export interface PgSettingsInput {
  /** Resolved API config (provides role names, database_id) */
  api: ApiStructure;
  /** Authenticated token (null for anonymous) */
  token: ConstructiveAPIToken | null;
  /** Per-request correlation ID */
  requestId: string;
  /** Client IP address (the server's trusted-hop `req.clientIp`) */
  clientIp?: string;
}

/**
 * Build pgSettings from the resolved API + auth token.
 *
 * These settings are applied via SET LOCAL in each transaction,
 * making them available to RLS policies and SQL functions.
 */
export function buildPgSettings(input: PgSettingsInput): Record<string, string> {
  const { api, token, requestId, clientIp } = input;
  const settings: Record<string, string> = {};

  // Role: from token (authenticated) or api (anonymous fallback)
  if (token?.user_id) {
    settings['role'] = api.roleName || 'authenticated';
    settings['jwt.claims.user_id'] = token.user_id;
  } else {
    settings['role'] = api.anonRole || 'anonymous';
  }

  // Session claims
  if (token?.session_id) {
    settings['jwt.claims.session_id'] = token.session_id;
  }

  // Session lineage (token exchange chains)
  if (token?.root_session_id) {
    settings['jwt.claims.root_session_id'] = token.root_session_id;
  }
  if (token?.parent_session_id) {
    settings['jwt.claims.parent_session_id'] = token.parent_session_id;
  }

  // Declared purpose of the credential
  if (token?.intent) {
    settings['jwt.claims.intent'] = token.intent;
  }

  // Acting principal: a service account or bot when the credential names one,
  // otherwise the user. Policies generated over `current_principal_id()` admit
  // nobody when this claim is absent, so a signed-in user always carries it.
  const principalId = token?.principal_id || token?.user_id;
  if (principalId) {
    settings['jwt.claims.principal_id'] = principalId;
  }

  // Database context
  if (api.databaseId) {
    settings['jwt.claims.database_id'] = api.databaseId;
  }

  // API provenance — which API surface this request arrived through.
  // Derived server-side by resolving the hostname through the scoped routing
  // plane (resolve_route -> api_id); never taken from client-supplied headers,
  // body, or token payload.
  if (api.apiId) {
    settings['jwt.claims.api_id'] = api.apiId;
  }

  // Distributed tracing
  settings['request.id'] = requestId;

  // Client metadata (for audit functions)
  if (clientIp) {
    settings['jwt.claims.ip_address'] = clientIp;
  }

  return { ...settings, ...readOnlyPgSettings(token) };
}
