# @pgpmjs/export

<p align="center" width="100%">
  <img height="250" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<p align="center" width="100%">
  <a href="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml">
    <img height="20" src="https://github.com/constructive-io/constructive/actions/workflows/run-tests.yaml/badge.svg" />
  </a>
   <a href="https://github.com/constructive-io/constructive/blob/main/LICENSE"><img height="20" src="https://img.shields.io/badge/license-MIT-blue.svg"/></a>
   <a href="https://www.npmjs.com/package/@pgpmjs/export"><img height="20" src="https://img.shields.io/github/package-json/v/constructive-io/constructive?filename=pgpm%2Fexport%2Fpackage.json"/></a>
</p>

Export tools for extracting database migrations from existing PostgreSQL databases. Supports both direct SQL queries and GraphQL-based data fetching.

## Features

- **SQL Export** — Extract migrations directly from a PostgreSQL database via `pg` queries
- **GraphQL Export** — Extract migrations via a PostGraphile GraphQL endpoint
- **Cross-flow parity** — Both flows produce identical output for the same source data
- **Metadata export** — Export metaschema, services, and module metadata tables
- **Table-data export** — Generic deterministic row-data dumps (`exportTablesData`,
  `buildDataDeployScript` / `buildDataRevertScript` / `buildDataVerifyScript`): one
  INSERT per table in stable order, volatile-default columns excluded via pg_catalog
  volatility (no regex on default text), replayed under
  `session_replication_role = replica`, with ID-precise reverts and divide-by-zero
  verify checks. These scripts are the data/fixtures parts a `@pgpmjs/bundle`
  envelope ships. All SQL is emitted through `@constructive-io/query-builder`.

## Usage

```typescript
import { exportMigrations, exportGraphQL, GraphQLClient } from '@pgpmjs/export';
```

### Deploying an `auth:supabase` export

Run the app export against the Supabase database as its `postgres` role, not
`supabase_admin`. Do not run `pgpm admin-users bootstrap`: Supabase manages its
own roles, including `anon`, `authenticator` and `authenticated`.

Before applying the migrations, create only the missing Constructive roles
required by the export. For a standard membership export:

```sql
DO $$
DECLARE
  role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anonymous', 'administrator', 'authenticated_client'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', role_name);
    END IF;
  END LOOP;
END;
$$;
```

Do not grant `anon` automatic inheritance from `anonymous`. Install the app
dependencies, then deploy the app package with `pgpm deploy --database postgres`
from its module directory, or pass `--package <app-package>` from the workspace
root. Explicitly name the target database if it differs. The export generates
the signup sync migration; wire the PostgREST pre-request hook separately as
described in the `@pgpm/supabase` README.
