# orgAgentResourceChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentResourceChunk records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Unified Search API fields:** `bodyTrgmSimilarity`, `langCodeTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```bash
csdk org-agent-resource-chunk list
csdk org-agent-resource-chunk list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-resource-chunk list --limit 10 --after <cursor>
csdk org-agent-resource-chunk find-first --where.<field>.<op> <value>
csdk org-agent-resource-chunk search <query>
csdk org-agent-resource-chunk get --id <UUID>
csdk org-agent-resource-chunk create --body <String> --orgAgentResourceId <UUID> [--chunkIndex <Int>] [--embedding <Vector>] [--entityId <UUID>] [--langCode <String>] [--metadata <JSON>]
csdk org-agent-resource-chunk update --id <UUID> [--body <String>] [--chunkIndex <Int>] [--embedding <Vector>] [--entityId <UUID>] [--langCode <String>] [--metadata <JSON>] [--orgAgentResourceId <UUID>]
csdk org-agent-resource-chunk delete --id <UUID>
```

## Examples

### List orgAgentResourceChunk records

```bash
csdk org-agent-resource-chunk list
```

### List orgAgentResourceChunk records with pagination

```bash
csdk org-agent-resource-chunk list --limit 10 --offset 0
```

### List orgAgentResourceChunk records with cursor pagination

```bash
csdk org-agent-resource-chunk list --limit 10 --after <cursor>
```

### Find first matching orgAgentResourceChunk

```bash
csdk org-agent-resource-chunk find-first --where.id.equalTo <value>
```

### List orgAgentResourceChunk records with field selection

```bash
csdk org-agent-resource-chunk list --select id,id
```

### List orgAgentResourceChunk records with filtering and ordering

```bash
csdk org-agent-resource-chunk list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk org-agent-resource-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select body,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk search "semantic query" --auto-embed --select body,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk list --where.embedding.vector "semantic query" --auto-embed --select body,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk org-agent-resource-chunk update --embedding "new text to embed" --auto-embed
```

### Fuzzy search via trigram similarity (`trgmBody`)

```bash
csdk org-agent-resource-chunk list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select body,bodyTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmLangCode`)

```bash
csdk org-agent-resource-chunk list --where.trgmLangCode.value "approximate query" --where.trgmLangCode.threshold 0.3 --select body,langCodeTrgmSimilarity
```

### Full-text search via tsvector (`search`)

```bash
csdk org-agent-resource-chunk list --where.search "search query" --select body,searchTsvRank
```

### Composite search (unifiedSearch dispatches to all text adapters)

```bash
csdk org-agent-resource-chunk list --where.unifiedSearch "search query" --select body,bodyTrgmSimilarity,langCodeTrgmSimilarity,searchTsvRank,searchScore
```

### Search with pagination and field projection

```bash
csdk org-agent-resource-chunk list --where.unifiedSearch "query" --limit 10 --select id,body,searchScore
csdk org-agent-resource-chunk search "query" --limit 10 --select id,body,searchScore
```

### Create a orgAgentResourceChunk

```bash
csdk org-agent-resource-chunk create --body <String> --orgAgentResourceId <UUID> [--chunkIndex <Int>] [--embedding <Vector>] [--entityId <UUID>] [--langCode <String>] [--metadata <JSON>]
```

### Get a orgAgentResourceChunk by id

```bash
csdk org-agent-resource-chunk get --id <value>
```
