# BM25 Adapter

Relevance-ranked search using BM25 scoring via the `pg_textsearch` extension. Best for document search where ranking quality matters.

## How It Works

The BM25 adapter:
1. **Gathers** BM25 index information during the Graphile gather phase (via `Bm25CodecPlugin`)
2. **Detects** text columns that have a BM25 index (from `build.input.pgBm25Indexes`)
3. **Registers** a `Bm25SearchInput` type (`{ query: String!, indexName: String }`)
4. **Generates** BM25 score as a computed field and orderBy enum

## Adapter Configuration

```typescript
import { createBm25Adapter } from 'graphile-search';

createBm25Adapter({
  filterPrefix: 'bm25',  // default: 'bm25'
})
```

## Generated GraphQL

Given a table with a BM25 index on the `content` column:

### Filter

```graphql
query {
  allDocuments(where: { bm25Content: { query: "database indexing" } }) {
    nodes {
      title
      contentBm25Score
    }
  }
}
```

### Score Field

```graphql
type Document {
  contentBm25Score: Float  # BM25 score (negative, more negative = more relevant)
}
```

### OrderBy

```graphql
enum DocumentsOrderBy {
  CONTENT_BM25_SCORE_ASC   # most relevant first (most negative)
  CONTENT_BM25_SCORE_DESC  # least relevant first
}
```

## Score Semantics

| Property | Value |
|----------|-------|
| Metric | `score` |
| Lower is better | Yes (more negative = more relevant) |
| Range | Unbounded (uses sigmoid normalization in searchScore) |

## Adapter Flags

| Flag | Value |
|------|-------|
| `isSupplementary` | `false` (primary adapter) |
| `isIntentionalSearch` | `true` (triggers supplementary adapters like trgm) |
| `supportsTextSearch` | `true` (included in unifiedSearch composite filter) |

## Prerequisites

- `pg_textsearch` extension enabled (pre-enabled in Constructive stack)
- A BM25 index on a text column (`CREATE INDEX ... USING bm25 ...`)
- `Bm25CodecPlugin` loaded (included automatically by `UnifiedSearchPreset`)

## Index Discovery

`Bm25CodecPlugin` reads the BM25 indexes from the build's own introspection result during the Graphile gather phase: the `pg_index` rows whose index class uses the `bm25` access method, mapped to the table columns they cover. It runs no extra query (stock and CNC scoped introspection both include the index, index class and access method rows), and a failed introspection fails the build as usual. The result is passed to the schema phase as `build.input.pgBm25Indexes` (by pgService, then `schema.table.column`), so every build sees exactly the indexes of the catalog it introspected, even while other builds run in the same process.

The exported `bm25IndexStore` Map is deprecated: the adapter no longer reads it, and it only mirrors the most recent gather in the process. To supply indexes yourself, pass `createBm25Adapter({ bm25IndexStore })`.
