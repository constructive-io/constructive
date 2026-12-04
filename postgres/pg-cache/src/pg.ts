import { Logger } from '@pgpmjs/logger';
import { parseEnvNumber } from '12factor-env';
import pg from 'pg';
import { getPgEnvOptions, PgConfig, PgPoolConfig } from 'pg-env';

import { getActivePgPoolFactory, PgPoolFactory } from './driver';
import { pgCache } from './lru';
import { applyQueryDeadline } from './query-deadline';

const log = new Logger('pg-cache');
const poolPolicies = new WeakMap<pg.Pool, {
  queryTimeoutMillis: number;
  keepAliveInitialDelayMillis: number;
  warnedAboutKeepAlive: boolean;
}>();

export const buildConnectionString = (
  user: string,
  password: string,
  host: string,
  port: string | number,
  database: string
): string =>
  `postgres://${user}:${password}@${host}:${port}/${database}`;

/**
 * Read per-pool configuration from environment variables.
 *
 * Supports:
 * - PG_POOL_MAX: Maximum clients per pool (default: 5)
 * - PG_POOL_IDLE_TIMEOUT_MS: Close idle clients after ms (default: 30000)
 * - PG_POOL_CONNECTION_TIMEOUT_MS: Fail connect() after ms (default: 5000)
 * - PG_POOL_KEEPALIVE_INITIAL_DELAY_MS: Start TCP keepalive probes after ms
 *   without traffic (default: 10000). Node sends up to 10 probes one second
 *   apart, so a connection whose server vanished fails about 20 s after it
 *   went quiet instead of never.
 *
 * The query deadline (PG_POOL_QUERY_TIMEOUT_MS) is not a node-postgres pool
 * option; see `getPgQueryTimeout`.
 */
export function getPgPoolConfig(overrides?: PgPoolConfig): pg.PoolConfig {
  return {
    max: overrides?.max ?? parseEnvNumber(process.env.PG_POOL_MAX) ?? 5,
    idleTimeoutMillis: overrides?.idleTimeoutMillis ?? parseEnvNumber(process.env.PG_POOL_IDLE_TIMEOUT_MS) ?? 30000,
    connectionTimeoutMillis: overrides?.connectionTimeoutMillis ?? parseEnvNumber(process.env.PG_POOL_CONNECTION_TIMEOUT_MS) ?? 5000,
    keepAlive: true,
    keepAliveInitialDelayMillis:
      overrides?.keepAliveInitialDelayMillis ?? parseEnvNumber(process.env.PG_POOL_KEEPALIVE_INITIAL_DELAY_MS) ?? 10000,
    ...(overrides?.allowExitOnIdle !== undefined && { allowExitOnIdle: overrides.allowExitOnIdle }),
  };
}

/**
 * How long a query on a pool's connection may wait for PostgreSQL before the
 * connection is given up (see `applyQueryDeadline`): `overrides`, then
 * PG_POOL_QUERY_TIMEOUT_MS, then `fallback` (default 0, no limit). The
 * limit is off by default because pg-cache also serves migrations whose
 * statements may run for a long time; a server that bounds its statements
 * passes its own fallback.
 */
export function getPgQueryTimeout(overrides?: PgPoolConfig, fallback = 0): number {
  return overrides?.queryTimeoutMillis ?? parseEnvNumber(process.env.PG_POOL_QUERY_TIMEOUT_MS) ?? fallback;
}

/**
 * Default pool factory: builds a real `pg.Pool` over TCP. This is the behavior
 * used whenever no alternate driver is registered (see `./driver`).
 */
export const defaultPgPoolFactory: PgPoolFactory = (pgConfig): pg.Pool => {
  const config = getPgEnvOptions(pgConfig);
  const { user, password, host, port, database } = config;
  const connectionString = buildConnectionString(user, password, host, port, database);
  const poolConfig = getPgPoolConfig(pgConfig.pool);
  const pgPool = new pg.Pool({ connectionString, ...poolConfig });
  const policy = {
    queryTimeoutMillis: getPgQueryTimeout(pgConfig.pool),
    keepAliveInitialDelayMillis: poolConfig.keepAliveInitialDelayMillis ?? 10000,
    warnedAboutKeepAlive: false
  };
  poolPolicies.set(pgPool, policy);

  /**
   * IMPORTANT: Pool-level error handler for idle connection errors.
   *
   * WHY THIS EXISTS:
   * pg-pool maintains a pool of database connections. When a connection is idle
   * (not actively running a query) and the server terminates it (e.g., during
   * database cleanup via pg_terminate_backend), pg-pool emits an 'error' event
   * on the pool's EventEmitter. In Node.js, an EventEmitter 'error' event with
   * no listeners is FATAL and crashes the entire process with an unhelpful
   * stack trace showing internal pg-pool/pg-protocol objects.
   *
   * WHY THIS IS SAFE (does NOT swallow real errors):
   * This handler ONLY catches errors emitted on IDLE pooled connections via
   * the EventEmitter pattern. It does NOT intercept errors from active queries.
   *
   * Error paths in pg-pool:
   * 1. QUERY ERRORS (pool.query(), client.query()):
   *    - Returned via Promise rejection
   *    - Bubble up through async/await as normal exceptions
   *    - NOT affected by this handler - they still throw as expected
   *    - Examples: syntax errors, constraint violations, connection refused
   *
   * 2. IDLE CONNECTION ERRORS (this handler):
   *    - Emitted via EventEmitter when server kills an idle connection
   *    - Without a handler: crashes Node.js process
   *    - With this handler: logged and process continues
   *    - Examples: pg_terminate_backend during cleanup, server restart
   *
   * WHEN THIS FIRES:
   * - pgpm test-packages creates temp databases, deploys, then drops them
   * - Dropping requires pg_terminate_backend() to kill active connections
   * - Idle connections in the pool receive PostgreSQL error 57P01
   * - This handler catches that expected cleanup error
   *
   * PostgreSQL error codes handled:
   * - 57P01: admin_shutdown (terminating connection due to administrator command)
   *   This is EXPECTED during database teardown and logged at debug level.
   *
   * All other error codes are logged at error level for visibility but do not
   * crash the process, allowing the test harness to continue and report results.
   */
  pgPool.on('error', (err: Error & { code?: string }) => {
    if (err.code === '57P01') {
      // Expected during database cleanup - log at debug level
      log.debug(`Pool ${database} connection terminated (expected during cleanup): ${err.message}`);
    } else {
      // Unexpected pool error - log at error level for visibility
      // Note: This does NOT swallow query errors - those still throw via Promise rejection
      log.error(`Pool ${database} unexpected idle connection error [${err.code || 'unknown'}]: ${err.message}`);
    }
  });

  /**
   * Client-level error handler for checked-out connections.
   *
   * The pool handler above covers idle clients only: pg-pool removes its own
   * listener while a client is checked out (a request's transaction, a schema
   * introspection). When the server ends such a connection (a restart, a
   * failover, pg_terminate_backend), pg rejects the query in flight AND emits
   * 'error' on the client itself. With no listener that event is fatal: the
   * whole process exits, dropping every other request. PostGraphile adds this
   * listener to pools it creates and leaves it to callers that pass their own
   * pool, as the GraphQL server does with this one.
   *
   * This listener only keeps the process alive; it does not swallow anything.
   * The owner still sees the error through the rejected query (and any later
   * query on that client), and the pool discards the broken client when it is
   * released. An idle client's error also reaches the pool handler above, so
   * this one logs at debug level instead of reporting it twice.
   *
   * The same hook bounds every query on the client by the pool's query
   * deadline, when one is set (see `applyQueryDeadline`).
   */
  pgPool.on('connect', (client) => {
    applyQueryDeadline(
      client,
      () => policy.queryTimeoutMillis,
      (err) => log.debug(`Pool ${database} client connection error [${err.code || 'unknown'}]: ${err.message}`),
      (queryTimeoutMillis) => {
        log.warn(`Pool ${database}: no answer from PostgreSQL within ${queryTimeoutMillis} ms; closing the connection`);
      }
    );
  });

  return pgPool;
};

export const getPgPool = (pgConfig: Partial<PgConfig> & { pool?: PgPoolConfig }): pg.Pool => {
  const config = getPgEnvOptions(pgConfig);
  const { database } = config;
  if (pgCache.has(database)) {
    const cached = pgCache.get(database);
    if (cached) {
      const policy = poolPolicies.get(cached);
      if (policy) {
        const requested = getPgQueryTimeout(pgConfig.pool);
        if (Number.isFinite(requested) && requested > 0 &&
          (!(policy.queryTimeoutMillis > 0) || requested < policy.queryTimeoutMillis)) {
          policy.queryTimeoutMillis = requested;
        }
        const keepAliveDelay = pgConfig.pool?.keepAliveInitialDelayMillis ??
          parseEnvNumber(process.env.PG_POOL_KEEPALIVE_INITIAL_DELAY_MS);
        if (keepAliveDelay !== undefined && keepAliveDelay !== policy.keepAliveInitialDelayMillis &&
          !policy.warnedAboutKeepAlive) {
          policy.warnedAboutKeepAlive = true;
          log.warn(`Pool ${database} already has TCP keepalive configured with a ${policy.keepAliveInitialDelayMillis} ms delay; ignoring later delay ${keepAliveDelay} ms`);
        }
      }
      return cached;
    }
  }

  // Route through the registered driver (default = pg.Pool over TCP). A custom
  // factory may return any QueryablePool (e.g. an in-process PGlite pool); it is
  // treated as a pg.Pool since that is the only surface consumers use.
  const factory = getActivePgPoolFactory() ?? defaultPgPoolFactory;
  const pgPool = factory(pgConfig) as pg.Pool;

  pgCache.set(database, pgPool);
  return pgPool;
};
