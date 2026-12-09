# @constructive-io/graphql-env

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/graphql-env"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=graphql%2Fenv%2Fpackage.json"/></a>
</p>

Constructive environment configuration with GraphQL/Graphile support.

This package extends `@pgpmjs/env` with GraphQL-specific environment variable parsing and defaults for Constructive applications.

## Installation

```bash
npm install @constructive-io/graphql-env
```

## Usage

```typescript
import { getEnvOptions } from '@constructive-io/graphql-env';

// Get merged options (core PGPM + GraphQL defaults + env vars + config)
const options = getEnvOptions();

// With overrides
const options = getEnvOptions({
  graphile: { schema: ['public', 'app'] },
  features: { simpleInflection: true }
});
```

## Environment Variables

In addition to all environment variables supported by `@pgpmjs/env`, this package parses:

### GraphQL Schema
- `GRAPHILE_SCHEMA` - Comma-separated list of PostgreSQL schemas to expose

The server always uses schema-scoped introspection for its `main` PostgreSQL
service: each handler introspects only its API's schemas and their dependency
closure. There is no switch back to stock introspection (`main: false` is
rejected), because stock introspection retains the whole database in every
cached handler. The scoped options are configured through the Graphile preset
in `pgpm.json` or runtime options under
`graphile.preset.gather.pgScopedIntrospection.main`.

### Scoped introspection environment overrides

The server maps these variables to
`graphile.preset.gather.pgScopedIntrospection.main`. `main` is the internal
PostgreSQL service name, not the routing service name (such as `local`).

| Variable | Accepted values |
| --- | --- |
| `GRAPHILE_SCOPED_INTROSPECTION_CATALOG_TYPES` | `all` or `dependency-closure` |
| `GRAPHILE_SCOPED_INTROSPECTION_CAPABILITY_EXTENSIONS` | Comma-separated extension names, e.g. `pg_trgm,vector` |

- Unset variables do not override `pgpm.json`. With neither, the server uses
  Crystal's defaults (`catalogTypes: "all"`).
- Each variable overrides only its own field. Extension lists replace the
  configured array, trim names and remove duplicates. An explicitly empty or
  whitespace-only extension variable clears the list to `[]`; unset preserves it.
- Catalog values must match one of the two lowercase choices exactly; an empty
  catalog value is invalid. Empty CSV items such as `pg_trgm,,vector` are invalid.
  Invalid settings fail option resolution with the variable name.
- Precedence remains defaults < config file < environment < explicit runtime
  options. These variables affect only `main`.

```bash
export GRAPHILE_SCOPED_INTROSPECTION_CATALOG_TYPES=dependency-closure
export GRAPHILE_SCOPED_INTROSPECTION_CAPABILITY_EXTENSIONS=pg_trgm,vector
```

Restart the server after changing its environment. `capabilityExtensions`
retains introspection metadata for extension capabilities; it does not install
PostgreSQL extensions or change the API's exposed schemas.

### Grafast Cache Limits
- `GRAPHILE_QUERY_CACHE_MAX_LENGTH` - Maximum parsed and validated queries retained per schema
- `GRAPHILE_OPERATIONS_CACHE_MAX_LENGTH` - Maximum operations retained for plan lookup per schema
- `GRAPHILE_OPERATION_PLANS_CACHE_MAX_LENGTH` - Maximum context/variable-specific plans retained per operation

Each cache limit must be a safe integer of at least `2`. When omitted, Grafast's
upstream default for that cache remains in effect.

### HTTP Connections
- `GRAPHQL_KEEP_ALIVE_TIMEOUT_MS` - How long the GraphQL server keeps an idle keep-alive connection open (default `95000`; `0` never closes one)

Maps to `server.http.keepAliveTimeoutMs`. It must be an integer from `0` to
`86400000`, and longer than the idle timeout of the proxy in front of the
server (Traefik 90 s, AWS ALB and nginx 60 s by default). The explorer (`cnc
explorer`) uses the same setting. See the `@constructive-io/graphql-server`
README.

### Server Shutdown
- `GRAPHQL_SHUTDOWN_DELAY_MS` - After SIGTERM, how long the GraphQL server keeps serving before it refuses new connections (default `5000`)
- `GRAPHQL_SHUTDOWN_GRACE_MS` - How long in-flight requests may run once new connections are refused (default `15000`)

Both map to `server.shutdown` (`delayMs`, `graceMs`). Each must be an integer
from `0` to `2147483647`, and together with 5000 ms of cleanup they must not
exceed `2147483647`. The explorer (`cnc explorer`) uses the same settings. See
the `@constructive-io/graphql-server` README for the shutdown sequence.

### WebSockets
- `GRAPHQL_WS_CREDENTIAL_RECHECK_MS` - How often the GraphQL server checks the credentials of an open WebSocket again, once a subscription on it has authenticated (default `60000`)

Maps to `server.websockets.credentialRecheckMs`. It must be an integer from
`1000` to `2147483647`. A socket whose credentials are no longer accepted is
closed with 4403.

### Schema Build Limits
- `GRAPHILE_BUILD_CONCURRENCY` - Handler builds that may run at once in the process (default `2`, at least `1`)
- `GRAPHILE_BUILD_QUEUE_MAX` - Builds that may wait for a slot (default `64`; `0` refuses at once while every slot is busy)
- `GRAPHILE_BUILD_QUEUE_WAIT_MS` - How long a build may wait for a slot (default `30000`; `0` never waits)

A request whose API has no cached handler waits for a build slot. When the
queue is full or the wait expires, the request is refused with HTTP 503, a
`Retry-After` header (the queue wait in seconds, at most 60) and the
`SCHEMA_BUILD_UNAVAILABLE` error code, so clients and load balancers can retry. A build that cannot reach the database is
answered like any other request the database cannot serve: HTTP 503,
`Retry-After: 5` and the `SERVICE_UNAVAILABLE` error code. Invalid values fail
option resolution with the variable name.

### Grafast Explain
- `GRAPHILE_EXPLAIN` - Allow clients to request Grafast plan/SQL output via the `x-graphql-explain` header (off unless set)

### Feature Flags
- `FEATURES_SIMPLE_INFLECTION` - Enable simple inflection plugin
- `FEATURES_OPPOSITE_BASE_NAMES` - Enable opposite base names
- `FEATURES_POSTGIS` - Enable PostGIS support

### API Configuration
- `API_IS_PUBLIC` - Whether API is public
- `API_EXPOSED_SCHEMAS` - Comma-separated list of exposed schemas
- `API_META_SCHEMAS` - Comma-separated list of meta schemas
- `API_ANON_ROLE` - Anonymous role name
- `API_ROLE_NAME` - Default role name
- `API_FLUSH_TOKEN` - Bearer token required by `POST /flush`; the route is not mounted when unset
- `API_INTROSPECTION_ROLE` - Role PostGraphile introspects as; unset means the pool's connecting role

## Defaults

GraphQL defaults are provided by `@constructive-io/graphql-types`:

```typescript
{
  graphile: {
    schema: [],
    extends: [],
    preset: {}
  },
  features: {
    simpleInflection: true,
    oppositeBaseNames: true,
    postgis: true
  },
  api: {
    exposedSchemas: [],
    anonRole: 'administrator',
    roleName: 'administrator',
    isPublic: true,
    metaSchemas: ['routing_public', 'metaschema_public', 'metaschema_modules_public']
  }
}
```

For example, this enables scoped introspection with the defaults for the
server's default `main` service:

```json
{
  "graphile": {
    "preset": {
      "gather": {
        "pgScopedIntrospection": { "main": true }
      }
    }
  }
}
```

Advanced options can be supplied when a service needs a specific catalog
policy or extension capability:

```json
{
  "graphile": {
    "preset": {
      "gather": {
        "pgScopedIntrospection": {
          "main": {
            "catalogTypes": "dependency-closure",
            "capabilityExtensions": ["pg_trgm"]
          }
        }
      }
    }
  }
}
```

## When to Use

- Use `@constructive-io/graphql-env` for Constructive applications that need GraphQL/Graphile configuration
- Use `@pgpmjs/env` for pure PGPM tooling that doesn't need GraphQL support
