import { Logger } from '@pgpmjs/logger';
import { parseEnvNumber } from '12factor-env';
import { createHmac, randomBytes } from 'crypto';
import pg from 'pg';
import { getPgEnvOptions, PgConfig, PgPoolConfig } from 'pg-env';

import { getActivePgPoolFactory, PgPoolFactory, PgPoolOptions } from './driver';
import { pgCache } from './lru';
import { applyQueryDeadline } from './query-deadline';

const log = new Logger('pg-cache');
// Keys appear in logs, so the password digest in them is salted per process.
const keySalt = randomBytes(32);
const poolPolicies = new WeakMap<pg.Pool, {
  queryTimeoutMillis: number;
  keepAliveInitialDelayMillis: number;
  warnedAboutKeepAlive: boolean;
  resetSessionOnRelease: boolean;
  sessionOptions: string | undefined;
  warnedAboutSessionSettings: boolean;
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
 * option; see `getPgQueryTimeout`. `sessionSettings` become the connections'
 * startup options.
 */
export function getPgPoolConfig(overrides?: PgPoolConfig): pg.PoolConfig {
  const options = mergeStartupOptions(process.env.PGOPTIONS, startupOptions(overrides?.sessionSettings));
  return {
    max: overrides?.max ?? parseEnvNumber(process.env.PG_POOL_MAX) ?? 5,
    idleTimeoutMillis: overrides?.idleTimeoutMillis ?? parseEnvNumber(process.env.PG_POOL_IDLE_TIMEOUT_MS) ?? 30000,
    connectionTimeoutMillis: overrides?.connectionTimeoutMillis ?? parseEnvNumber(process.env.PG_POOL_CONNECTION_TIMEOUT_MS) ?? 5000,
    keepAlive: true,
    keepAliveInitialDelayMillis:
      overrides?.keepAliveInitialDelayMillis ?? parseEnvNumber(process.env.PG_POOL_KEEPALIVE_INITIAL_DELAY_MS) ?? 10000,
    ...(overrides?.allowExitOnIdle !== undefined && { allowExitOnIdle: overrides.allowExitOnIdle }),
    ...(options !== undefined && { options }),
  };
}

/**
 * Startup options (`-c name=value`, space-separated) for `sessionSettings`.
 * PostgreSQL's `pg_split_opts()` splits on any whitespace (`isspace`), so
 * backslashes and all whitespace characters in a value are escaped with a
 * backslash.
 */
const startupOptions = (settings?: Record<string, string>): string | undefined => {
  const entries = Object.entries(settings ?? {});
  if (entries.length === 0) return undefined;
  return entries
    .map(([name, value]) => `-c ${name}=${value.replace(/[\\\s]/g, (c) => `\\${c}`)}`)
    .join(' ');
};

/**
 * Combine `PGOPTIONS` with `sessionSettings` startup options. Passing `options`
 * on `pg.PoolConfig` causes node-postgres to ignore `process.env.PGOPTIONS`, so
 * prepend any env options when `sessionSettings` are set.
 */
const mergeStartupOptions = (
  envOptions: string | undefined,
  sessionOptions: string | undefined
): string | undefined => {
  if (sessionOptions === undefined) return undefined;
  const trimmedEnv = envOptions?.trim();
  return trimmedEnv ? `${trimmedEnv} ${sessionOptions}` : sessionOptions;
};

/**
 * What a session reset runs: back to the login role (`RESET ALL` keeps a
 * session-level role), then every setting back to its session default.
 */
const RESET_SESSION = 'SET SESSION AUTHORIZATION DEFAULT; RESET ALL';

type PgClientInternal = pg.PoolClient & {
  _ending?: boolean;
  _queryable?: boolean;
  _errorAllQueries?: (error: Error) => void;
  getTransactionStatus?: () => string | null;
  connection: { stream: { destroy(error?: Error): void } };
};

/**
 * Synchronously mark a client unqueryable, abort any queued queries, and
 * destroy its socket. Setting `_queryable = false` synchronously ensures
 * `pg-pool._release()` immediately removes the client instead of returning it
 * to `_idle` or a waiting caller; `_errorAllQueries` ensures no queued query is
 * dispatched on `ReadyForQuery` after a failed session reset.
 */
const destroyConnection = (client: pg.PoolClient, error: Error): void => {
  const internal = client as unknown as PgClientInternal;
  internal._queryable = false;
  internal._errorAllQueries?.(error);
  internal.connection.stream.destroy(error);
};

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
  const poolConfig = getPgPoolConfig(pgConfig.pool);
  const connection = pgConfig.ssl === undefined
    ? { connectionString: buildConnectionString(user, password, host, port, database) }
    : { user, password: password || ((): undefined => undefined), host, port, database, ssl: pgConfig.ssl };
  const pgPool = new pg.Pool({ ...connection, ...poolConfig });
  const policy = {
    queryTimeoutMillis: getPgQueryTimeout(pgConfig.pool),
    keepAliveInitialDelayMillis: poolConfig.keepAliveInitialDelayMillis ?? 10000,
    warnedAboutKeepAlive: false,
    resetSessionOnRelease: pgConfig.pool?.resetSessionOnRelease === true,
    sessionOptions: startupOptions(pgConfig.pool?.sessionSettings),
    warnedAboutSessionSettings: false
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

  /**
   * Session reset (`resetSessionOnRelease`). Transaction-local settings end
   * with their transaction, but a role or setting made at session level
   * (`SET`, `SET ROLE`, `set_config(..., false)`) stays on the connection, and
   * the pool would hand it to the next caller.
   *
   * pg-pool emits 'release' before it returns the client to the idle list or
   * to a waiting caller, and node-postgres runs a client's queries in the order
   * they were issued, so the reset runs before the next caller's first query.
   * The reset returns each setting to its session default, which includes the
   * startup options from `sessionSettings`, so set there anything a session
   * must keep. It keeps prepared statements and LISTEN registrations, which
   * `DISCARD ALL` would drop.
   *
   * A connection that cannot be reset does not serve another caller: one left
   * inside a transaction (its next ROLLBACK would undo the reset) and one whose
   * reset fails are closed. Clients released with an error, and clients
   * pg-pool removes right after this event (pool ending, client ending or no
   * longer queryable; the checks pg-pool's own release makes), are not reset.
   */
  pgPool.on('release', (err: Error | undefined, client: pg.PoolClient) => {
    if (err || !policy.resetSessionOnRelease) return;
    const state = client as pg.PoolClient & {
      _ending?: boolean;
      _queryable?: boolean;
      getTransactionStatus?: () => string | null;
    };
    if (pgPool.ending || state._ending || state._queryable === false) return;
    if (state.getTransactionStatus && state.getTransactionStatus() !== 'I') {
      log.warn(`Pool ${database}: a connection was released inside a transaction; closing it`);
      destroyConnection(client, new Error('pg-cache: connection released inside a transaction'));
      return;
    }
    client.query(RESET_SESSION, (resetErr: (Error & { code?: string }) | null) => {
      if (!resetErr) return;
      const message = `Pool ${database}: could not reset a released connection; closing it [${resetErr.code || 'unknown'}]: ${resetErr.message}`;
      if (/Connection terminated/i.test(resetErr.message)) log.debug(message);
      else log.warn(message);
      destroyConnection(client, resetErr);
    });
  });

  return pgPool;
};

/** `[host, port, database, user, password digest, ssl?]` */
const poolKey = ({ host, port, database, user, password }: PgConfig, ssl?: boolean): string => {
  const digest = createHmac('sha256', keySalt).update(password ?? '').digest('hex').slice(0, 16);
  return JSON.stringify([host, port, database, user, digest, ...(ssl === undefined ? [] : [ssl])]);
};

export const getPgPool = (pgConfig: PgPoolOptions): pg.Pool => {
  const config = getPgEnvOptions(pgConfig);
  const { database } = config;
  const key = poolKey(config, pgConfig.ssl);
  if (pgCache.has(key)) {
    const cached = pgCache.get(key);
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
        // One caller that shares the pool across users is enough to need it.
        if (pgConfig.pool?.resetSessionOnRelease === true) {
          policy.resetSessionOnRelease = true;
        }
        // Connections already started with their options; say so rather than
        // let a reset return them to defaults the caller did not ask for.
        const sessionOptions = startupOptions(pgConfig.pool?.sessionSettings);
        if (sessionOptions !== undefined && sessionOptions !== policy.sessionOptions &&
          !policy.warnedAboutSessionSettings) {
          policy.warnedAboutSessionSettings = true;
          log.warn(`Pool ${database} already starts its connections with ${policy.sessionOptions ? `'${policy.sessionOptions}'` : 'no session settings'}; ignoring later session settings '${sessionOptions}'`);
        }
      }
      return cached;
    }
  }

  if (pgCache.isClosed) {
    throw new Error(`Cannot add to cache after it has been closed (key: ${key})`);
  }

  // Route through the registered driver (default = pg.Pool over TCP). A custom
  // factory may return any QueryablePool (e.g. an in-process PGlite pool); it is
  // treated as a pg.Pool since that is the only surface consumers use.
  const factory = getActivePgPoolFactory() ?? defaultPgPoolFactory;
  const pgPool = factory(pgConfig) as pg.Pool;

  try {
    pgCache.set(key, pgPool, database);
  } catch (err) {
    try {
      void Promise.resolve(pgPool.end()).catch(() => {});
    } catch {
      // Preserve the original cache error if ending the pool throws synchronously.
    }
    throw err;
  }
  return pgPool;
};

const rebuilds = new Map<string, Promise<pg.Pool>>();

/**
 * End this connection's pool and create a new one, for a caller that has given
 * up on the old one (after an outage or a password change). Every pool for the
 * same host, port, database and user is ended, whichever password built it, and
 * cleanup callbacks run so holders drop it. Concurrent calls share one rebuild.
 * Resolves once the old pools have ended or been cut off.
 */
export const rebuildPgPool = (pgConfig: PgPoolOptions): Promise<pg.Pool> => {
  const key = poolKey(getPgEnvOptions(pgConfig), pgConfig.ssl);
  let rebuild = rebuilds.get(key);
  if (!rebuild) {
    rebuild = (async () => {
      // Everything in the key but the password digest.
      const connection = `${JSON.stringify(JSON.parse(key).slice(0, 4)).slice(0, -1)},`;
      for (const stale of pgCache.keys(connection)) pgCache.delete(stale);
      const pool = getPgPool(pgConfig);
      await pgCache.waitForDisposals();
      return pool;
    })().finally(() => rebuilds.delete(key));
    rebuilds.set(key, rebuild);
  }
  return rebuild;
};
