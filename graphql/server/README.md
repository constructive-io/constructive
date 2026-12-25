# @constructive-io/graphql-server

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@constructive-io/graphql-server"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=graphql%2Fserver%2Fpackage.json"/></a>
</p>

**Constructive GraphQL Server** is an Express-based server built on PostGraphile. It reads Constructive metadata to select API schemas, applies RLS-aware auth, and exposes a production-ready GraphQL API.

## 🚀 Quick Start

### Use as SDK

Install the package:

```bash
pnpm add @constructive-io/graphql-server @constructive-io/graphql-env
```

Start a server:

```ts
import { getEnvOptions } from '@constructive-io/graphql-env';
import { GraphQLServer } from '@constructive-io/graphql-server';

GraphQLServer(
  getEnvOptions({
    pg: { database: 'constructive_db' },
    server: { host: '0.0.0.0', port: 3000 },
  })
);
```

> **Tip:** Set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` to control DB connectivity.
> See [Configuration](#configuration) for the full list of supported env vars and defaults.

### Local Development (this repo)

```bash
pnpm install
cd graphql/server
pnpm dev
```

This starts the server with env defaults from `@constructive-io/graphql-env`.

> **Tip:** Set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE` to control DB connectivity.
> See [Configuration](#configuration) for the full list of supported env vars and defaults.

## What it does

Platform deployments connect through one pgpm-provisioned `NOSUPERUSER INHERIT
NOBYPASSRLS` login, configured only with `PGUSER`/`PGPASSWORD`. Startup and
routing queries run as that login, so rows behind member RLS stay hidden from
it: standing and routing settings are read through static, login-only
`SECURITY DEFINER` readers in `function_resolution`. Requests switch to
`authenticated` or `anonymous`, so PostgreSQL enforces their RLS policies.

The server checks that login the first time it resolves an API. If the login
is a superuser, has `BYPASSRLS`, or can `SET ROLE` into a role that does, a
production server (`NODE_ENV=production`) refuses every API with HTTP 500 and
logs `SERVER_LOGIN_FORBIDDEN`; other environments log a warning once, since
local development often connects as a superuser.

Runs an Express server that wires CORS, uploads, domain parsing, auth, and PostGraphile into a single GraphQL endpoint. It serves `/graphql` and `/graphiql`, injects per-request `pgSettings`, and flushes cached schemas on demand or via database notifications. When meta API is enabled, it resolves API config (schemas, roles, modules) from the meta schema using the request host and enforces `api.isPublic`, with optional header overrides in private mode; when meta API is disabled, it serves the fixed schemas and roles from `api.exposedSchemas`, `api.anonRole`, and `api.roleName`.

## Key Features

- Automatic GraphQL API generation from PostgreSQL schemas
- RLS-aware authentication and per-request `pgSettings`
- Meta-schema routing by domain + subdomain
- GraphiQL and health check endpoints
- Schema cache flush via `/flush` or database notifications
- Opt-in observability for memory, DB activity, and Graphile build debugging

## Router database connection

The server uses the served `pg` connection for routing by default. Set
`routerPg` in `pgpm.json` or in the server options to read routes and routing
settings from a different connection. You can also set `ROUTER_PGHOST`,
`ROUTER_PGPORT`, `ROUTER_PGUSER`, `ROUTER_PGPASSWORD`, and `ROUTER_PGDATABASE`.
Unset router settings inherit their values from `pg`; on the same PostgreSQL
instance, setting only `ROUTER_PGDATABASE` is enough if the login can access both
databases. GraphQL schemas and queries still use the served database.

To compare routes before switching traffic, set `routerPg.shadowRead: true` or
`ROUTER_PG_SHADOW_READ=true` (off by default). Live routing and routing
settings use the served database in this mode. On an uncached host lookup, a
separate router database is queried in the background. The server logs
`[routing-shadow-read]` warnings for mismatches and router query errors
without changing the response. Disable shadow reads to use the configured
router database for live routing.

Set `routerPg.placementRouting: true` or `ROUTER_PG_PLACEMENT_ROUTING=true`
to serve GraphQL from the tenant placement returned by the router database.
The router login needs access to `router_private.resolve_placement(uuid)`.
Requests recheck the active placement on every request, including cached
routes. A missing, inactive, or stale placement returns HTTP 503 instead of
using the served database. An updated generation invalidates the cached route
and handler; a changed connection replaces the old pool. Placement TLS is
enforced when enabled in the directory. By default tenant connections use the
served database credentials; programmatic callers can supply
`routerPg.resolvePlacementCredentials` to look up a placement's secret reference.

## Schema notification recovery

`GraphQLServer()` starts a dedicated `LISTEN "schema:update"` session on the
served database. When
embedding `Server` directly, call `addEventListener()` once; repeated calls
coalesce. Close it with `await server.close()` during shutdown.

The listener reconnects after connection errors, connection end, or a stalled
query. It probes the held session every 30 seconds, gives LISTEN and each probe
5 seconds to finish, and retries connections after 5 seconds. Failed sessions
are destroyed instead of returned to the query pool. Shutdown cancels retries
and does not wait for an unresponsive session to acknowledge UNLISTEN.

After LISTEN succeeds, the process invalidates all routing, GraphQL handler,
and storage discovery caches. PostgreSQL does not replay notifications missed
while disconnected. In-flight lookups and handler builds from before the
invalidation cannot repopulate those caches; affected requests resolve again.
Recovery can therefore cause a temporary burst of schema rebuilds.

## Realtime subscriptions

An API's subscriptions listen on one PostgreSQL connection, shared by all of
them. When PostgreSQL drops it (a restart, a failover, a terminated backend),
the server closes the API's subscribed WebSockets with 1012 (Service Restart),
so graphql-ws clients reconnect and subscribe again. Changes committed while a
client is disconnected are not delivered, as after any reconnect.

A `connected and listening for changes; invalidated all services` log confirms
successful subscription and invalidation. Subsequent `schema:update` messages
use the normal per-database flush. If that flush fails, all caches are
invalidated conservatively and the failure is logged.

## Observability

`@constructive-io/graphql-server` includes an opt-in observability mode for local debugging.

- Master switch: `GRAPHQL_OBSERVABILITY_ENABLED=true`
- Debug routes: `GET /debug/memory`, `GET /debug/db`
- Background sampler: periodic NDJSON snapshots under `graphql/server/logs/`
- CLI helpers:
  - `pnpm debug:memory:analyze`
  - `pnpm debug:heap:capture`

Observability only activates when all of the following are true:

- `GRAPHQL_OBSERVABILITY_ENABLED=true`
- `NODE_ENV=development`
- the server is bound to a loopback host such as `localhost`, `127.0.0.1`, or `::1`

When those conditions are not met, the debug routes are not mounted and the sampler does not start. This keeps the default runtime surface minimal and prevents the observability layer from being exposed remotely.

For the operational workflow, sampler output, and heap snapshot usage, see [docs/memory-debugging.md](./docs/memory-debugging.md).

## Routes

- `GET /healthz` -> health check
- `GET /graphiql` -> GraphiQL UI (disabled by default when `NODE_ENV=production`; override with `GRAPHILE_GRAPHIQL`)
- `GET /graphql` / `POST /graphql` -> GraphQL endpoint
- `POST /flush` -> clears cached Graphile schema for the current API; mounted only when `API_FLUSH_TOKEN` is set, and requires `Authorization: Bearer $API_FLUSH_TOKEN`. Without the variable the route is not served (404) — operators deploying a schema-cache flush must set it on the server and on every caller. The `LISTEN/NOTIFY` invalidation path is unaffected.
- `GET /debug/memory` -> memory/process/Graphile debug snapshot when observability is enabled
- `GET /debug/db` -> PostgreSQL activity/locks/pool debug snapshot when observability is enabled

## Auth cookies and CSRF

Browsers authenticate with the `constructive_session` cookie; every other client sends `Authorization: Bearer <accessToken>`.

- A successful sign-in mutation (`signIn`, `signInSso`, `signInMagicLink`, `signInEmailOtp`, `completeMfaChallenge`, …) returns the access token in the response body and also sets `constructive_session` (plus `constructive_device_token` when the mutation returns a device id). `Max-Age` comes from the API's auth settings (default 86400 s; `rememberMe: true` uses the remember-me duration).
- `signUp` never signs anyone in: it returns no access token and sets no session cookie, so its answer is the same whether or not the address already has an account. Verify the email (`verifyEmail`), then call `signIn`.
- `signOut` always answers with expired `constructive_session` and `constructive_device_token` cookies (`Max-Age=0`), however the request authenticated and whether or not the mutation succeeded. `revokeSession` / `revokeAllSessions` clear them on success.
- Every request gets a `csrf_token` cookie (readable by JS, one day). On methods other than GET, HEAD, and OPTIONS, requests to `/graphql`, `/fn`, and `/v1` that carry `constructive_session` without a Bearer token must echo the token in `X-CSRF-Token` and send an allowed `Origin`. Allowed origins are the request's own origin, the routed API's CORS origins, and the explicit `server.origin` fallback. A CORS wildcard does not bypass CSRF. Invalid or missing tokens or origins are refused with a JSON 403.

### Non-browser clients (native apps, CLIs, servers)

Send `X-Constructive-Session-Cookie: omit` on every request. Sign-in mutations then set no auth cookie: read `accessToken` from the response body and send it as `Authorization: Bearer <accessToken>`. Any other value of the header is refused with 400 `INVALID_SESSION_COOKIE_HEADER` before the operation runs. The header does not bypass CSRF: a request that still carries `constructive_session` without a Bearer header is checked like a browser's, so sign out with the Bearer token (its response expires any session cookie the client was given before it opted out).

## Scoped routing

This is a production-only server: every request is resolved through the scoped-routing plane. There is no static single-tenant mode and no flag to disable routing. For single-database local development without route resolution or a database id, use [`@constructive-io/graphql-dev-server`](../dev-server/README.md).

- The server resolves the request host with a single `resolve_route()` call against the compiled route bindings in `routing_public`, mapping host → tenant/api/database/role.
- Only APIs where `api.is_public` matches `API_IS_PUBLIC` are served.
- In private mode (`API_IS_PUBLIC=false`), you can override with headers:
  - `X-Api-Name` + `X-Database-Id`
  - `X-Schemata` + `X-Database-Id`
  - `X-Meta-Schema` + `X-Database-Id`
- A resolved database id is always required. There is no default database, so a request that resolves without a database id is rejected (`NO_DATABASE_ID` → HTTP 500).

## Configuration

Configuration is merged from defaults, config files, and env vars via `@constructive-io/graphql-env`. See `graphql/env/README.md` for the full list and examples.

| Env var                        | Purpose                               | Default                                                       |
| ------------------------------ | ------------------------------------- | ------------------------------------------------------------- |
| `PGHOST`                       | Postgres host                         | `localhost`                                                   |
| `PGPORT`                       | Postgres port                         | `5432`                                                        |
| `PGUSER`                       | Postgres user                         | `postgres`                                                    |
| `PGPASSWORD`                   | Postgres password                     | `password`                                                    |
| `PGDATABASE`                   | Postgres database                     | `postgres`                                                    |
| `GRAPHILE_SCHEMA`              | Comma-separated schemas to expose     | empty                                                         |
| `GRAPHILE_GRAPHIQL`            | Serve `/graphiql` UI and static assets | `false` when `NODE_ENV=production`, `true` otherwise         |
| `FEATURES_SIMPLE_INFLECTION`   | Enable simple inflection              | `true`                                                        |
| `FEATURES_OPPOSITE_BASE_NAMES` | Enable opposite base names            | `true`                                                        |
| `FEATURES_POSTGIS`             | Enable PostGIS support                | `true`                                                        |
| `API_IS_PUBLIC`                | Serve public APIs only                | `true`                                                        |
| `API_EXPOSED_SCHEMAS`          | Additional schemas to expose          | empty                                                         |
| `API_META_SCHEMAS`             | Meta schemas to query                 | `routing_public,metaschema_public,metaschema_modules_public` |
| `API_ANON_ROLE`                | Anonymous role name                   | `administrator`                                               |
| `API_ROLE_NAME`                | Authenticated role name               | `administrator`                                               |
| `API_FLUSH_TOKEN`              | Bearer token required by `POST /flush`; route is not mounted when unset | empty                        |
| `API_INTROSPECTION_ROLE`       | Role PostGraphile introspects as; unset means the pool's connecting role. Naming a role with fewer grants removes fields from the schema | empty |
| `GRAPHQL_OBSERVABILITY_ENABLED` | Master switch for debug routes and sampler | `false`                                                  |
| `GRAPHQL_DEBUG_SAMPLER_ENABLED` | Enables periodic NDJSON sampling when observability is on | `true`                                   |
| `GRAPHQL_DEBUG_SAMPLER_INTERVAL_MS` | Sampler interval in milliseconds | `10000`                                                       |
| `GRAPHQL_DEBUG_SAMPLER_DIR`    | Override output directory for sampler logs | `graphql/server/logs`                                     |
| `GRAPHQL_KEEP_ALIVE_TIMEOUT_MS` | How long an idle keep-alive connection stays open; `0` never closes one | `95000`                                 |
| `GRAPHQL_SHUTDOWN_DELAY_MS`    | After SIGTERM, how long the server keeps serving before it refuses new connections | `5000`                   |
| `GRAPHQL_SHUTDOWN_GRACE_MS`    | How long in-flight requests may run once new connections are refused | `15000`                                 |

## Behind a proxy

A proxy keeps idle connections to the server open and sends later requests on
them. The server must not be the first to close one: a proxy that has just
written a request to a connection the server is closing gets no answer, does
not retry a POST, and replies 502. Node closes idle connections after 5
seconds, sooner than any common proxy, so the server keeps them open for 95
seconds instead, longer than the idle timeouts of Traefik (90 s), AWS ALB and
nginx (60 s). Behind a proxy that keeps them longer, set
`GRAPHQL_KEEP_ALIVE_TIMEOUT_MS` (or `server.http.keepAliveTimeoutMs`) above its
timeout.

## Shutdown

`GraphQLServer()` handles SIGTERM (sent by Kubernetes and Docker) and SIGINT
(Ctrl-C):

1. After SIGTERM it keeps serving for `GRAPHQL_SHUTDOWN_DELAY_MS`, because a
   load balancer can still route new connections to the instance until it
   notices the instance is stopping. SIGINT skips this step.
2. It stops accepting connections, closes WebSockets (clients reconnect to
   another instance) and idle keep-alive connections, and answers further
   requests on open connections with `Connection: close`.
3. In-flight requests get up to `GRAPHQL_SHUTDOWN_GRACE_MS` to finish. After
   that their connections are closed.
4. It then stops the schema listener and releases the Graphile handlers and
   PostgreSQL pools, and exits with code 0.

The process exits with code 1 if releasing resources fails, if the whole
shutdown takes longer than the delay plus the grace period plus 5 seconds, or
if a second signal arrives. With the defaults the shutdown fits in Kubernetes'
default 30-second termination grace period. If you raise either value, raise
`terminationGracePeriodSeconds` as well.

Both timings can also be set as `server.shutdown.delayMs` and
`server.shutdown.graceMs` in the options or config file; `getEnvOptions()`
validates them.

pg-cache ends every pool when the process receives SIGTERM. `stopOnSignals()`,
which `GraphQLServer()` uses, turns that off with pg-cache's
`disableCloseOnSignal()` and closes the pools itself once requests have
drained. When embedding `Server` directly, install the same handling with
`stopOnSignals(server, { timings: opts.server?.shutdown })`, or call
`server.shutdown(resolveShutdownTimings(opts.server?.shutdown))` from your own
handler after calling `disableCloseOnSignal()`. The shutdown ends with the
process-wide Graphile caches and pools, so it is meant for the only server in
a process.

The draining and signal handling live in `@pgpmjs/server-utils`
(`RequestDrain`, `stopOnSignals`). `cnc explorer` uses them with the same
settings, so a pod that runs both containers stops as quickly as the server.

## Testing

Use `supertest` or your HTTP client of choice against `/graphql`. For RLS-aware tests, provide a `Bearer` token and ensure the API's auth function is available.

## Related Packages

- `@constructive-io/graphql-env` - env parsing + defaults for GraphQL
- `@constructive-io/graphql-types` - shared types and defaults
- `graphile-settings` - PostGraphile configuration
- `graphile-meta-schema` - meta schema support
