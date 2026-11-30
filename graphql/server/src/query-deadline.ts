import { PROTECTION_BOUNDS } from '@constructive-io/express-context';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { getPgQueryTimeout } from 'pg-cache';

/**
 * How long a query on the server's database pool may go unanswered before
 * pg-cache gives up on its connection: the query fails, and the connection is
 * closed instead of going back to the pool.
 *
 * A live PostgreSQL ends a slow request statement itself, at the request's
 * statement_timeout, which a tenant can raise up to the platform ceiling. The
 * deadline only has to catch a connection that went silent (a vanished
 * server, a black-holed network path, a frozen database), so it sits just
 * above that ceiling and never cuts a statement PostgreSQL would still allow.
 * PG_POOL_QUERY_TIMEOUT_MS overrides it; 0 turns it off.
 */
export const DEFAULT_QUERY_TIMEOUT_MS = PROTECTION_BOUNDS.statementTimeoutMs.max + 10_000;

/** The server's options, with its database pool bounded by the query deadline. */
export const withQueryDeadline = (opts: ConstructiveOptions): ConstructiveOptions => ({
  ...opts,
  pg: {
    ...opts.pg,
    pool: {
      ...opts.pg?.pool,
      queryTimeoutMillis: getPgQueryTimeout(opts.pg?.pool, DEFAULT_QUERY_TIMEOUT_MS)
    }
  }
});
