---
name: constructive-api-access
description: "The two allowed ways to call a Constructive GraphQL API: the generated typed SDK for schemas known at build time, or `_meta` through `@constructive-io/data` for dynamic and user-defined schemas. Use before writing any code that reads or writes a Constructive API, when choosing between codegen and `_meta`, or when reviewing hand-written GraphQL, fetch calls or custom introspection."
metadata:
  author: constructive-io
  version: "1.0.0"
---

# Constructive API access: two lanes

Every call to a Constructive GraphQL API goes through one of two lanes.
**Anything in between is not allowed.**

## Endpoint discovery and storage

- Configure one platform entry URL per environment. From that entry, platform
  tooling uses the generated typed SDK to read `Api.serviceUrl` for database
  APIs and `PlatformApi.serviceUrl` for platform APIs. Use the returned URLs
  unchanged. Never pattern-match or construct hostnames (including `api-`,
  `auth-`, `admin-`, or `storage-` prefixes), guess a URL, or append
  `/graphql`. Treat missing required endpoints as configuration errors.
- A running app or script with one tenant URL already returned by the platform
  can discover its other APIs through `_meta { apis { name url kind tags } }`
  on that URL, using the supported metadata client rather than a custom query.
- Codegen's `EndpointContext` is the single client contract. Static apps call
  generated `loadEndpoints()` to fetch `/.well-known/constructive/config.json`
  from their own origin. The static gateway serves it from database rows with
  `ETag` and `Cache-Control: no-cache`. SSR receives a single projected
  `EndpointContext` environment value from the infrastructure config store and
  passes it to generated `defineEndpoints(context)`. A local-dev plugin serves
  the same path from the CLI context. Never bake API URLs into `.env*`,
  `NEXT_PUBLIC_*ENDPOINT`, `VITE_*ENDPOINT`, or source files.
- All object storage, bucket management, and file uploads, including
  `uploadSiteFiles`, go to the dedicated `storage` API. Keep
  `constructive_storage_public` off the main `api`. Site metadata, releases,
  previews, and routes belong to the site control plane (`api` /
  `routing_public`); the static gateway serves public site hosts.
- The server computes allowed `corsOrigins` as the union of `cors_settings`
  and the origins of the database's published sites. Cross-origin static apps
  send bearer tokens in `Authorization`; use first-party auth routes if
  cookies are needed.

## Pick the lane

Ask: **are the tables and fields known when the code is written?**

| Answer | Lane | Use |
|---|---|---|
| Yes: platform APIs, your application's own schema | Typed | Generated SDK (ORM client, React Query hooks or CLI) |
| No: user-defined or per-tenant tables, generic grids, explorers, importers | Dynamic | `_meta` through `@constructive-io/data` |

A feature that touches both uses each lane for its own part: the SDK for the
fixed tables, `_meta` for the dynamic ones.

## Not allowed

- Hand-written GraphQL query or mutation strings, including `gql` literals and
  template strings that splice in table or field names.
- `fetch` or a GraphQL client with your own documents and response types.
- Hand-written types that mirror a schema instead of generated ones.
- Guessing names by convention (`all${Plural}`, `create${Type}`) instead of
  reading them from the generated SDK or from metadata.
- Your own `_meta` query, `_meta` types or introspection-to-query builder. A
  second copy drifts from the contract.

If neither lane can express what you need, that is a gap to fix in codegen,
`graphile-meta` or `@constructive-io/data`. Do not work around it locally.

## Typed lane: generated SDK

Platform APIs are already published as `@constructive-io/sdk` (ORM, one
namespace per API) and `@constructive-sdk/cli`. For your own schema, generate:

```bash
cnc codegen --endpoint <graphql-url> --output ./src/generated --orm           # ORM client
cnc codegen --endpoint <graphql-url> --output ./src/generated --react-query   # React Query hooks
```

```ts
import { createClient } from './generated/orm';

const db = createClient({ endpoint });
const result = await db.contact
  .findMany({ select: { id: true, email: true }, first: 50 })
  .execute();
```

Regenerate when the schema changes and never edit the output. Model and field
names come from your schema; read the generated README for them.

## Dynamic lane: `_meta` + `@constructive-io/data`

`_meta` is served by `graphile-meta`, which `ConstructivePreset` includes (see
the [`graphile-meta`](../graphile-meta/SKILL.md) skill). The client package is
published from
[`constructive-io/blocks`](https://github.com/constructive-io/blocks/tree/main/packages/data),
not from this repository.

This is a first-class lane, not a fallback. It runs against the same PostGraphile
schema as the generated SDKs, and both are built on
`@constructive-io/graphql-query`.

`execute` is your own authenticated transport: it takes `(document, variables)`,
returns `data` and throws on GraphQL errors. Documents are strings or
`TypedDocumentString` objects, so send `String(document)`.

```ts
import {
  META_CAPABILITY_INTROSPECTION_DOCUMENT,
  assertMetaQuery,
  assessMetaCapabilities,
  buildCreateDocument,
  buildListDocument,
  buildMetaDocument,
  createTableModelResolver,
  type MetaCapabilityIntrospectionQuery,
  type MetaQuery
} from '@constructive-io/data';

declare function execute<T = unknown>(
  document: { toString(): string },
  variables?: Record<string, unknown>
): Promise<T>;

// 1. Check the server's `_meta` contract and ask only for fields it has.
const { compatibility, capabilities } = assessMetaCapabilities(
  await execute<MetaCapabilityIntrospectionQuery>(META_CAPABILITY_INTROSPECTION_DOCUMENT)
);
if (compatibility.status !== 'compatible') throw new Error('Unsupported _meta contract');

// 2. Load metadata, then model only the table you need.
const meta = await execute<MetaQuery>(buildMetaDocument(capabilities));
assertMetaQuery(meta);
const model = await createTableModelResolver(meta).resolve(execute, 'Contact');

// 3. Build documents from the model.
const list = buildListDocument(model, { first: 50 });
const page = list.read(await execute(list.document, list.variables));

const create = buildCreateDocument(model, { email: 'a@example.com' });
await execute(create.document, create.variables);
```

`buildFindOneDocument`, `buildUpdateDocument` and `buildDeleteDocument` cover the
rest. `_meta` can list operations the current role cannot run; the resolved
`TableModel` is checked against standard introspection, so decide what to offer
from the model, not from raw `_meta`.

For imports in either lane, see the
[`tabular-import`](../tabular-import/SKILL.md) skill.

## Related

- `orm-*`, `hooks-*`, `cli-*`: generated references for the platform SDKs
- [`constructive-cli`](../constructive-cli/SKILL.md): CLI generation
- [`graphile-bulk-mutations`](../graphile-bulk-mutations/SKILL.md): bulk writes
