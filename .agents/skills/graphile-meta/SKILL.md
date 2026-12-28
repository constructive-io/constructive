---
name: graphile-meta
description: The _meta schema-introspection plugin for PostGraphile v5 (MetaSchemaPlugin / MetaSchemaPreset in graphile-meta, re-exported by graphile-settings). Exposes a single _meta root query describing every table's fields, indexes, constraints, relations, inflection names, root query/mutation names, and smart-tag-derived metadata (storage, search, i18n, realtime). Use when asked to "expose database metadata in GraphQL", "add a field to _meta", "understand the _meta query", "drive codegen from _meta", or when adding a new smart-tag-detected metadata builder to the meta-schema plugin.
compatibility: PostGraphile v5, graphile-meta, graphile-settings, graphile-build-pg
metadata:
  author: constructive-io
  version: "1.0.0"
---

# Graphile Meta — the `_meta` Introspection Plugin

For Constructive API work, follow the [endpoint discovery, storage, and CORS rules](../constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

A single PostGraphile v5 plugin that adds a `_meta` root query exposing the
database's structural metadata (tables, fields, indexes, constraints, relations)
plus Constructive-specific feature metadata derived from smart tags (storage,
search, i18n, realtime). It is how clients work with schemas they do not know at
build time.

> Client code does not query `_meta` by hand. Use `@constructive-io/data`, or the
> generated SDK for known schemas: see
> [`constructive-api-access`](../constructive-api-access/SKILL.md).

**Package:** `graphile-meta` — plugin lives in
`graphile/graphile-meta/src/`
(exposed as `MetaSchemaPlugin` / `MetaSchemaPreset`, and re-exported from
`graphile-settings` for backward compatibility).

> This skill covers the GraphQL `_meta` introspection query, not the
> separate meta API codegen target.

## When to Apply

Use this skill when:
- Enabling or querying the `_meta` introspection query
- Understanding what schema metadata is available to codegen / clients
- Adding a new piece of table metadata to `_meta` (new smart-tag builder + type)
- Working out what `_meta` provides to clients and codegen
- Debugging why a table's `storage` / `search` / `i18n` / `realtime` (or a new
  `scope`) block is `null`

## Quick Start

```typescript
import { MetaSchemaPreset } from 'graphile-meta';
// (also re-exported from 'graphile-settings')
// (already included in ConstructivePreset)

const preset: GraphileConfig.Preset = {
  extends: [MetaSchemaPreset],
};
```

```graphql
query {
  _meta {
    tables {
      name
      tableName
      schemaName
      fields { name columnName type { pgType gqlType isArray } isNotNull hasDefault isPrimaryKey isForeignKey }
      indexes { name isUnique isPrimary columns }
      constraints { primaryKey { name } unique { name } foreignKey { name referencedTable } }
      relations { belongsTo { fieldName references { name } } hasMany { fieldName referencedBy { name } } manyToMany { fieldName rightTable { name } } }
      inflection { tableType allRows connection edge createInputType }
      query { all one create update delete }
      storage { isFilesTable isBucketsTable }
      search { algorithms columns { name algorithm } hasUnifiedSearch config { boostRecent } }
      i18n { translationTable translatableFields { name type } }
      realtime { subscriptionFieldName }
      derivedFrom { kind name tableName schemaName }
      companions { kind name tableName schemaName }
    }
  }
}
```

The `_meta` resolver reconciles metadata against the final executable schema on
its first execution for that schema, then returns the cached result.

## Architecture

Three files do the work; the flow is deliberately simple:

```
MetaSchemaPlugin (plugin.ts)
  ├─ gather.hooks.pgIntrospection_introspection → read pg_attrdef defaults
  ├─ gather.hooks.pgCodecs_attribute            → attach CHECK values, generated flags, type modifiers
  └─ schema.hooks.GraphQLObjectType_fields      → add _meta to the root Query
                                                   └─ first resolution: collectTablesMeta(build, info.schema)
```

1. **`GraphQLObjectType_fields` hook** appends `_meta` only when
   `context.scope.isRootQuery` is true. Its resolver walks
   `build.input.pgRegistry.pgResources`, validates every executable name against
   `info.schema`, and caches the result by final `GraphQLSchema` identity.
2. **`graphql-meta-field.ts`** constructs all the `Meta*` `GraphQLObjectType`s and
   the top-level `MetaSchema` type by hand (no PostGraphile codec plumbing — plain
   `graphql` types), so the shape is fully controlled here.

### Where each piece of metadata is built

| Metadata | Builder file | Source of truth |
|---|---|---|
| fields / types / enums | `type-mappings.ts` (`buildFieldMeta`) | codec attributes + gql type resolver |
| indexes, PK, unique, FK constraints | `constraint-meta-builders.ts` | `resource.uniques`, relations |
| belongsTo / hasOne / hasMany / manyToMany | `relation-meta-builders.ts` | `resource.getRelations()` |
| inflection names + root field names | `name-meta-builders.ts` | `build.inflection.*` |
| **storage** (`isFilesTable`,`isBucketsTable`) | `storage-search-meta-builders.ts` `buildStorageMeta` | `codec.extensions.tags.storageFiles` / `.storageBuckets` |
| **search** (algorithms, columns, unified, config) | `storage-search-meta-builders.ts` `buildSearchMeta` | tsvector/vector columns, `@bm25Index`, `@trgmSearch`, `@searchConfig` |
| **i18n** (translation table, translatable fields) | `storage-search-meta-builders.ts` `buildI18nMeta` | `@i18n` tag + text/citext column intersection |
| **realtime** (subscription field name) | `storage-search-meta-builders.ts` `buildRealtimeMeta` | `@realtime` tag |
| **derivedFrom / companions** (companion table links) | `companion-meta-builders.ts` `linkCompanionTables` (run in `collectTablesMeta`) | `@derivedFrom {kind, table, schema}` tag on the companion |

The type contracts for all of these live in `types.ts` (`TableMeta` and friends).

## Smart-tag-driven metadata

Feature metadata comes from **codec smart tags**
(`codec.extensions.tags.<tagName>`). PostGraphile reads smart tags from
PostgreSQL comments during introspection.

So the contract for surfacing a DB concept in `_meta` is:
**emit a smart tag in SQL → read `codec.extensions.tags.<tag>` in a builder →
map it onto a `Meta*` GraphQL type.**

## Adding a new metadata block to `_meta`

Worked pattern (this is exactly how the `scope` block was added — mirror the
`storage`/`search` precedent):

1. **Smart tag** — supply all the metadata the GraphQL block needs rather than
   making the plugin guess. For scope, that includes `scope`, `scopeTier`,
   `scopeKey`, and `scopeEntityTable`.
2. **`types.ts`** — add the interface (e.g. `ScopeMeta`) and a nullable field on
   `TableMeta` (`scope: ScopeMeta | null`).
3. **A builder** — add `buildScopeMeta(codec, inflectAttr): ScopeMeta | null`
   in a builder file (`scope` lives in `scope-meta-builders.ts`). Read
   `codec.extensions.tags` and return the values **verbatim**; return `null` when
   the tag is absent (the convention across all builders). Do NOT infer key
   columns from physical column names. Use the metadata supplied by the tag.
4. **`table-meta-builder.ts`** — call the builder inside `buildTableMeta` next to
   `buildStorageMeta`/`buildSearchMeta` and add it to the returned object.
5. **`graphql-meta-field.ts`** — declare a `MetaScope` `GraphQLObjectType` and add
   the `scope` field to `MetaTableType` (nullable, with a description).
6. **Tests** — extend `__tests__/meta-schema.test.ts` and its snapshot
   (`__snapshots__/meta-schema.test.ts.snap`). Metadata is tested in-process with
   mocked PostGraphile build resources (no live DB). Add a tagged fixture and an
   untagged fixture (asserting `null`).
   Run: `pnpm --filter graphile-meta exec jest --runInBand`

### Builder conventions (follow these)

- Return `null` (not an empty object) when the feature is not present — the
  GraphQL field is nullable and clients branch on presence.
- Read tags defensively: `(codec as any).extensions?.tags` may be undefined.
- Inflect column names before exposing them (`inflectAttr(attrName, codec)`), so
  `_meta` names match the GraphQL field names clients actually use.
- Keep detection logic pure and synchronous — it runs over already-introspected
  resources during schema finalization and first `_meta` execution.

## What `_meta` adds over introspection

`graphql-codegen` infers tables from standard introspection and uses `_meta` only
to enrich many-to-many junction keys (database sources, and endpoint sources that
provide it). Runtime clients such as `@constructive-io/data` combine both.
Beyond raw structure `_meta` carries *semantics* SDL alone does not:

- **Root operation names** (`query { all one create update delete }`) and
  **inflection names** (`connection`, `edge`, input/payload types), so clients do
  not re-derive inflection.
- **Storage**: which tables are files or buckets tables.
- **Search**: active algorithms, columns, and whether unified search exists.
- **i18n / realtime**: translatable fields and subscription names.
- **Scope**: the table's tier and `databaseId`/`orgId` key column.

## Presets & Plugins

| Export | Kind | Description |
|---|---|---|
| `MetaSchemaPreset` | preset | Adds the `_meta` query (bundled in `ConstructivePreset`) |
| `MetaSchemaPlugin` | plugin | The underlying plugin, usable a-la-carte |

## Common Pitfalls

| Issue | Cause | Fix |
|---|---|---|
| `_meta` field missing | `MetaSchemaPreset`/`Plugin` not loaded | Add the preset (or use `ConstructivePreset`) |
| Table missing from `_meta.tables` | Its schema isn't in the configured `pgSchemas`, or resource isn't a real table | Ensure the schema is in `makePgService({ schemas })`; virtual/function resources are skipped |
| `storage`/`search`/`i18n`/`realtime`/`scope` is `null` | No corresponding smart tag | Check that the tag is configured, re-introspect, and verify `codec.extensions.tags` |
| Stale metadata after schema change | `_meta` is cached by executable schema identity | Rebuild the schema (server uses LISTEN/NOTIFY cache invalidation) |
| New field not appearing | Added to `types.ts`/builder but not to `graphql-meta-field.ts` | The GraphQL types are hand-declared — add the field to `MetaTableType` and its object type |

## Related Skills

- `graphile-search` — the search plugin whose activation `_meta.search` reflects
- `constructive-api-access` — when to use `_meta` and when to use a generated SDK
- `constructive-cli` — generated CLI
