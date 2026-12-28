# Local Dev Setup

Quick-start for running the Constructive GraphQL server locally with Docker Postgres and pgpm.

## Prerequisites

- Docker (for Postgres)
- Node.js v22+
- pgpm: `npm install -g pgpm`

## Start PostgreSQL

```bash
pgpm docker start --image docker.io/constructiveio/postgres-plus:18 --recreate
eval "$(pgpm env)"
pgpm admin-users bootstrap --client --yes
pgpm admin-users add --test --yes
```

> **Important:** `eval "$(pgpm env)"` must be run as a separate command (not chained with `&&`) so the env vars are available for subsequent commands.

## Deploy Your Database

Navigate to your pgpm database workspace and deploy:

```bash
cd /path/to/your-database
pgpm deploy
```

This runs all migrations in your `pgpm.plan` and provisions the schema. If your module hasn't been deployed before, add `--createdb` to create the database:

```bash
pgpm deploy --database myapp --createdb --yes
```

For full deploy options, see the **pgpm** skill: [references/deploy.md](../../pgpm/references/deploy-lifecycle.md)

## Start GraphQL Server

```bash
cd graphql/server
PGDATABASE=myapp pnpm dev
```

Set `PGDATABASE` to match the database name you deployed to.

Use the configured platform entry URL for this environment. Discover other
APIs from the backend's `Api.serviceUrl` and `PlatformApi.serviceUrl` records.
For a health check, point `constructive api query '{ __typename }'` at the
configured CLI context. Local app dev uses a plugin to serve
`/.well-known/constructive/config.json` from the CLI context; the browser loads
it with `loadEndpoints()`. See the
[`constructive-api-access` skill](../../constructive-api-access/SKILL.md).

## Related

- **pgpm** skill — full deploy/revert/verify reference, Docker options, environment variables
- `constructive-sdk` skill — provision a user database after setup
