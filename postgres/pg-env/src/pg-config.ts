export interface PgConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

/**
 * Optional pool configuration.
 *
 * Passed through to node-postgres `pg.Pool` options, except
 * `queryTimeoutMillis`, which pg-cache applies itself.
 * When omitted, pg-cache falls back to its own env-var defaults.
 */
export interface PgPoolConfig {
  /** Maximum number of clients in the pool (env: PG_POOL_MAX, default: 5) */
  max?: number;
  /** Close idle clients after this many ms (env: PG_POOL_IDLE_TIMEOUT_MS, default: 30000) */
  idleTimeoutMillis?: number;
  /** Reject pool.connect() after this many ms (env: PG_POOL_CONNECTION_TIMEOUT_MS, default: 5000) */
  connectionTimeoutMillis?: number;
  /** Allow the Node process to exit while idle clients remain (default: false) */
  allowExitOnIdle?: boolean;
  /**
   * Send TCP keepalive probes on a connection that has carried no traffic for
   * this many ms, so a connection whose server vanished without closing it
   * fails instead of waiting forever (env: PG_POOL_KEEPALIVE_INITIAL_DELAY_MS,
   * default: 10000). Keepalive is always on for pools pg-cache creates.
   */
  keepAliveInitialDelayMillis?: number;
  /**
   * Fail a query, and close its connection, when PostgreSQL has not answered
   * it within this many ms (env: PG_POOL_QUERY_TIMEOUT_MS, default: 0, no
   * limit). This catches a connection that went silent; it is not a statement
   * timeout, so keep it above the longest statement the pool may run.
   */
  queryTimeoutMillis?: number;
  /**
   * Reset the session (`SET SESSION AUTHORIZATION DEFAULT; RESET ALL`) on
   * every connection the pool takes back, so a role or setting made at
   * session level (`SET`, `SET ROLE`, `set_config(..., false)`) is not carried
   * to whoever checks the connection out next (default: false). A server that
   * hands one pool's connections to different users turns it on. Applies to
   * pools pg-cache creates.
   */
  resetSessionOnRelease?: boolean;
  /**
   * Settings every connection of the pool starts its session with, sent as
   * startup options (`-c name=value`). `RESET ALL` returns to them, so they
   * hold across a session reset where a `SET` after connecting would not.
   */
  sessionSettings?: Record<string, string>;
}

export const defaultPgConfig: PgConfig = {
  host: 'localhost',
  port: 5432,
  user: 'postgres',
  password: 'password',
  database: 'postgres'
};