import { Logger } from '@pgpmjs/logger';
import { parseEnvNumber } from '12factor-env';
import { LRUCache } from 'lru-cache';
import pg from 'pg';

const log = new Logger('pg-cache');

const ONE_HOUR_IN_MS = 1000 * 60 * 60;
const ONE_DAY = ONE_HOUR_IN_MS * 24;
const ONE_YEAR = ONE_DAY * 366;

// Kubernetes sends only SIGTERM on pod shutdown
const SYS_EVENTS = ['SIGTERM'];

type PgPoolKey = string;

// Receives the database name for getPgPool pools, or the key for manually cached pools.
export type PoolCleanupCallback = (pgPoolKey: string) => void;

// --- Cache Configuration ---

export interface PgCacheConfig {
  /** Maximum number of pools in the LRU cache (env: PG_CACHE_MAX, default: 50) */
  max: number;
  /** TTL for cached pools in ms (default: ONE_YEAR) */
  ttl: number;
  /** How long closing waits for `pool.end()` before cutting its sockets, in ms (default: 10000) */
  endTimeoutMs: number;
}

/**
 * Read cache configuration from environment variables.
 *
 * Supports:
 * - PG_CACHE_MAX: Maximum number of pools (default: 50)
 * - PG_CACHE_TTL_MS: TTL in milliseconds (default: ONE_YEAR)
 * - PG_CACHE_END_TIMEOUT_MS: Bound on ending a pool (default: 10000)
 */
export function getPgCacheConfig(): PgCacheConfig {
  return {
    max: parseEnvNumber(process.env.PG_CACHE_MAX) ?? 50,
    ttl: parseEnvNumber(process.env.PG_CACHE_TTL_MS) ?? ONE_YEAR,
    endTimeoutMs: parseEnvNumber(process.env.PG_CACHE_END_TIMEOUT_MS) ?? 10000,
  };
}

/**
 * Cut the sockets of a pool that did not end in time: `pool.end()` waits for
 * every checked-out client, and one on a dead connection may never come back.
 * Pools from other drivers expose no clients and are only abandoned.
 */
const destroyClients = (pool: pg.Pool): void => {
  const { _clients } = pool as unknown as {
    _clients?: Array<pg.PoolClient & { connection?: { stream?: { destroy(error?: Error): void } } }>;
  };
  for (const client of [...(_clients ?? [])]) {
    client.on?.('error', () => {});
    client.connection?.stream?.destroy(new Error('pg-cache: pool did not end in time'));
  }
};

class ManagedPgPool {
  public isDisposed = false;
  private disposePromise: Promise<void> | null = null;

  constructor(
    public readonly pool: pg.Pool,
    public readonly key: string,
    public readonly database?: string
  ) {}

  async dispose(): Promise<void> {
    if (this.isDisposed) return this.disposePromise;

    this.isDisposed = true;
    this.disposePromise = (async () => {
      try {
        if (!this.pool.ended) {
          await this.pool.end();
          log.success(`pg.Pool ${this.key} ended.`);
        } else {
          log.info(`pg.Pool ${this.key} already ended.`);
        }
      } catch (err) {
        log.error(`Error ending pg.Pool ${this.key}: ${(err as Error).message}`);
        throw err;
      }
    })();

    return this.disposePromise;
  }
}

export class PgPoolCacheManager {
  private readonly disposals = new Map<ManagedPgPool, Promise<void>>();
  private closed = false;
  private cleanupCallbacks: Set<PoolCleanupCallback> = new Set();
  readonly config: PgCacheConfig;

  private readonly pgCache: LRUCache<PgPoolKey, ManagedPgPool>;

  constructor(config?: Partial<PgCacheConfig>) {
    const defaults = getPgCacheConfig();
    this.config = { ...defaults, ...config };

    this.pgCache = new LRUCache<PgPoolKey, ManagedPgPool>({
      max: this.config.max,
      ttl: this.config.ttl,
      updateAgeOnGet: true,
      dispose: (managedPool, key, reason) => {
        log.debug(`Disposing pg pool [${key}] (${reason})`);
        this.notifyCleanup(managedPool.database ?? key);
        this.disposePool(managedPool);
      }
    });
  }

  // Register a cleanup callback to be called when pools are disposed
  registerCleanupCallback(callback: PoolCleanupCallback): () => void {
    this.cleanupCallbacks.add(callback);
    // Return unregister function
    return () => {
      this.cleanupCallbacks.delete(callback);
    };
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get(key: PgPoolKey): pg.Pool | undefined {
    if (this.closed) {
      log.warn(`Cache is closed, ignoring get(${key})`);
      return undefined;
    }
    return this.pgCache.get(key)?.pool;
  }

  has(key: PgPoolKey): boolean {
    return this.pgCache.has(key);
  }

  set(key: PgPoolKey, pool: pg.Pool, database?: string): void {
    if (this.closed) throw new Error(`Cannot add to cache after it has been closed (key: ${key})`);
    this.pgCache.set(key, new ManagedPgPool(pool, key, database));
  }

  /** Keys of the cached pools that start with `prefix`. */
  keys(prefix = ''): PgPoolKey[] {
    return [...this.pgCache.keys()].filter(key => key.startsWith(prefix));
  }

  delete(key: PgPoolKey): void {
    if (this.pgCache.delete(key)) return;

    for (const [poolKey, { value }] of this.pgCache.dump()) {
      if (value.database === key) {
        this.pgCache.delete(poolKey);
      }
    }
  }

  deletePool(pool: pg.Pool): void {
    for (const [key, { value }] of this.pgCache.dump()) {
      if (value.pool === pool) this.pgCache.delete(key);
    }
  }

  clear(): void {
    const entries = [...this.pgCache.entries()];
    this.pgCache.clear();
    for (const [key, managedPool] of entries) {
      this.notifyCleanup(managedPool.database ?? key);
      this.disposePool(managedPool);
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.clear();
    await this.waitForDisposals();
    // Re-open the cache so it can accept new entries if the process
    // survives the shutdown signal (e.g. during provisioning or restart).
    this.closed = false;
  }

  /** Wait for the pools being ended, at most `endTimeoutMs`. */
  async waitForDisposals(): Promise<void> {
    if (this.disposals.size === 0) return;
    const pending = [...this.disposals];
    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([
      Promise.allSettled(pending.map(([, task]) => task)).then(() => false),
      new Promise<boolean>(resolve => {
        timer = setTimeout(() => resolve(true), this.config.endTimeoutMs);
      })
    ]);
    clearTimeout(timer);
    if (!timedOut) return;
    for (const [managedPool] of pending) {
      if (!this.disposals.has(managedPool)) continue;
      log.warn(`pg.Pool ${managedPool.key} did not end within ${this.config.endTimeoutMs} ms; closing its sockets`);
      destroyClients(managedPool.pool);
      this.disposals.delete(managedPool);
    }
  }

  private notifyCleanup(pgPoolKey: string): void {
    this.cleanupCallbacks.forEach(callback => {
      try {
        callback(pgPoolKey);
      } catch (err) {
        log.error(`Error in cleanup callback for pool ${pgPoolKey}: ${(err as Error).message}`);
      }
    });
  }

  private disposePool(managedPool: ManagedPgPool): void {
    if (managedPool.isDisposed) return;
    // dispose() has logged a failure; nobody may be waiting to receive it.
    const task = managedPool.dispose()
      .catch(() => {})
      .finally(() => this.disposals.delete(managedPool));
    this.disposals.set(managedPool, task);
  }
}

// Create the singleton instance
export const pgCache = new PgPoolCacheManager();

// --- Graceful Shutdown ---
const closePromise: { promise: Promise<void> | null } = { promise: null };

export const close = async (verbose = false): Promise<void> => {
  if (closePromise.promise) return closePromise.promise;

  closePromise.promise = (async () => {
    try {
      if (verbose) log.info('Closing pg cache...');
      await pgCache.close();
      if (verbose) log.success('PG cache disposed.');
    } finally {
      // Reset so close() can be called again if the process survives.
      closePromise.promise = null;
    }
  })();

  return closePromise.promise;
};

const signalListeners = SYS_EVENTS.map(event => {
  const listener = () => {
    log.info(`Received ${event}`);
    close();
  };
  process.on(event, listener);
  return { event, listener };
});

/**
 * Stop closing every pool when the process receives SIGTERM.
 *
 * Without other handling, pg-cache ends all pools on SIGTERM. A server that
 * is still answering requests must not lose its pools that way: it calls this
 * once at startup, drains its requests on SIGTERM, and then closes the pools
 * itself with `close()` / `teardownPgPools()`. Repeated calls do nothing.
 */
export const disableCloseOnSignal = (): void => {
  for (const { event, listener } of signalListeners.splice(0)) {
    process.removeListener(event, listener);
  }
};

export const teardownPgPools = async (verbose = false): Promise<void> => {
  return close(verbose);
};
