# pg-cache

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/pg-cache"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=postgres%2Fpg-cache%2Fpackage.json"/></a>
</p>

PostgreSQL connection pool LRU cache manager with zero PostGraphile dependencies.

## Installation

```bash
npm install pg-cache
```

## Features

- LRU cache for PostgreSQL connection pools
- Automatic pool cleanup and disposal
- Extensible cleanup callback system
- Service cache for general use
- Graceful shutdown handling
- TypeScript support

## Usage

### Basic Pool Management

```typescript
import { pgCache, getPgPool } from 'pg-cache';

// Get or create a cached pool
const pool = getPgPool({
  host: 'localhost',
  port: 5432,
  database: 'mydb',
  user: 'postgres',
  password: 'password'
});

// Use the pool
const result = await pool.query('SELECT NOW()');

// If the environment resolves to the same host, port and user, this reuses the pool.
const samePool = getPgPool({ database: 'mydb' });
```

Pools are keyed by resolved host, port, database and user.

### Direct Cache Access

```typescript
import { pgCache } from 'pg-cache';
import { Pool } from 'pg';

// Create and cache a pool manually
const pool = new Pool({ connectionString: 'postgres://...' });
pgCache.set('my-pool-key', pool);

// Retrieve it later
const cachedPool = pgCache.get('my-pool-key');

// Remove from cache (also disposes the pool)
pgCache.delete('my-pool-key');
```

For pools created through `getPgPool`, `pgCache.delete(database)` removes
all cached pools for that database name.

### Cleanup Callbacks

Register callbacks to be notified when pools are disposed. A callback receives
the database name for a `getPgPool` pool, or the key for a manually cached pool:

```typescript
import { pgCache } from 'pg-cache';

// Register a cleanup callback
const unregister = pgCache.registerCleanupCallback((poolKey: string) => {
  console.log(`Pool ${poolKey} was disposed`);
  // Clean up any resources associated with this pool
});

// Later, unregister if needed
unregister();
```

### Service Cache

A general-purpose cache is also provided:

```typescript
import { svcCache } from 'pg-cache';

// Cache any service or object
svcCache.set('my-service', myServiceInstance);
const service = svcCache.get('my-service');
```

### Graceful Shutdown

By default pg-cache closes every cached pool when the process receives
SIGTERM. A process that keeps serving requests after SIGTERM, such as an HTTP
server that drains them first, turns that off with `disableCloseOnSignal()`
and closes the pools itself once nothing uses them:

```typescript
import { close, disableCloseOnSignal } from 'pg-cache';

disableCloseOnSignal();

process.on('SIGTERM', async () => {
  await stopAcceptingAndDrainRequests(); // your server's own drain
  await close(); // or teardownPgPools()
  process.exit(0);
});
```

### Pool Settings

Pools created by `getPgPool` take these settings from `pool` in the config
passed to it, then from the environment:

| Setting | Environment variable | Default |
|---|---|---|
| `max` | `PG_POOL_MAX` | `5` |
| `idleTimeoutMillis` | `PG_POOL_IDLE_TIMEOUT_MS` | `30000` |
| `connectionTimeoutMillis` | `PG_POOL_CONNECTION_TIMEOUT_MS` | `5000` |
| `keepAliveInitialDelayMillis` | `PG_POOL_KEEPALIVE_INITIAL_DELAY_MS` | `10000` |
| `queryTimeoutMillis` | `PG_POOL_QUERY_TIMEOUT_MS` | `0` (no limit) |
| `resetSessionOnRelease` | none | `false` |
| `sessionSettings` | none | none |

TCP keepalive is always on for the default TCP driver. With the default delay,
an idle connection whose server vanished without closing it typically fails
after about 20 seconds. A cached pool keeps the delay it was created with and
warns if a later caller requests a different delay.

`queryTimeoutMillis` bounds how long a query may wait for PostgreSQL. When it
passes, the query fails and its connection is closed rather than returned to
the pool, so the next caller gets a fresh connection. It catches connections
that went silent; it is not a statement timeout, so keep it above the longest
statement the pool may run. The GraphQL server defaults to 130 seconds, just
above the highest request `statement_timeout`, and the same deadline also
applies to schema introspection on that pool. Standalone `pgpm deploy` has no
query deadline unless `PG_POOL_QUERY_TIMEOUT_MS` is set in its environment.

When a pool is reused, the shortest positive deadline requested for that
cached pool applies to queries started from then on, including on existing
clients. A later lookup cannot extend or disable it; `0` means no deadline
when no caller of that pool requests one. A custom pool driver controls its
own connection settings.

`resetSessionOnRelease` runs `SET SESSION AUTHORIZATION DEFAULT; RESET ALL`
on every connection the pool takes back, so a role or setting made at session
level (`SET`, `SET ROLE`, `set_config(..., false)`) is not carried to the next
caller. Transaction-local settings need no reset. Prepared statements and
LISTEN registrations are kept. A connection released inside a transaction, or
one whose reset fails, is closed rather than reused. The reset adds one round
trip to each checkout that takes a connection just released. The GraphQL
server turns it on, since one pool serves every user's requests. Once any
caller of a cached pool asks for it, the pool keeps resetting; a later lookup
cannot turn it off.

`sessionSettings` are sent as startup options (`-c name=value`), so every
connection starts its session with them and a reset returns to them; a `SET`
issued after connecting does not survive a reset. A cached pool keeps the
settings it was created with and warns if a later caller asks for different
ones. The GraphQL server starts its connections with
`jit_optimize_above_cost=-1`, which PostGraphile otherwise sets once per
connection (`DATAPLAN_PG_DONT_DISABLE_JIT=1` leaves JIT on).

## API Reference

### pgCache

The main PostgreSQL pool cache instance.

- `get(key: string): Pool | undefined` - Get a cached pool
- `set(key: string, pool: Pool): void` - Cache a pool
- `has(key: string): boolean` - Check if a pool is cached
- `delete(key: string): void` - Remove and dispose a pool
- `clear(): void` - Remove and dispose all pools
- `registerCleanupCallback(callback: (key: string) => void): () => void` - Register a cleanup callback

### getPgPool(config: Partial<PgConfig>): Pool

Get or create a cached PostgreSQL pool using the provided configuration.

### svcCache

A general-purpose LRU cache for services and objects.

### close() / teardownPgPools()

Gracefully close all cached pools and wait for disposal.

### disableCloseOnSignal()

Stop closing all cached pools on SIGTERM. Call it once, at startup, in a
process that runs its own shutdown and calls `close()` after it.

## Integration with Other Packages

This package is designed to be extended. For example, `graphile-cache` uses the cleanup callback system to automatically clean up PostGraphile instances when their associated pools are disposed.
