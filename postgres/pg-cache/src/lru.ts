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
}

/**
 * Read cache configuration from environment variables.
 *
 * Supports:
 * - PG_CACHE_MAX: Maximum number of pools (default: 50)
 * - PG_CACHE_TTL_MS: TTL in milliseconds (default: ONE_YEAR)
 */
export function getPgCacheConfig(): PgCacheConfig {
  return {
    max: parseEnvNumber(process.env.PG_CACHE_MAX) ?? 50,
    ttl: parseEnvNumber(process.env.PG_CACHE_TTL_MS) ?? ONE_YEAR,
  };
}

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
  private cleanupTasks: Promise<void>[] = [];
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

  delete(key: PgPoolKey): void {
    if (this.pgCache.delete(key)) return;

    for (const [poolKey, { value }] of this.pgCache.dump()) {
      if (value.database === key) {
        this.pgCache.delete(poolKey);
      }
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

  async waitForDisposals(): Promise<void> {
    if (this.cleanupTasks.length === 0) return;
    const tasks = [...this.cleanupTasks];
    this.cleanupTasks = [];
    await Promise.allSettled(tasks);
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
    const task = managedPool.dispose();
    this.cleanupTasks.push(task);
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
