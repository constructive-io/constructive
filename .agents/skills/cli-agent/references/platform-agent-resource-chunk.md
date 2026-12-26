# platformAgentResourceChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentResourceChunk records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Unified Search API fields:** `bodyTrgmSimilarity`, `langCodeTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```bash
csdk platform-agent-resource-chunk list
csdk platform-agent-resource-chunk list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-resource-chunk list --limit 10 --after <cursor>
csdk platform-agent-resource-chunk find-first --where.<field>.<op> <value>
csdk platform-agent-resource-chunk search <query>
csdk platform-agent-resource-chunk get --id <UUID>
csdk platform-agent-resource-chunk create --body <String> --platformAgentResourceId <UUID> [--chunkIndex <Int>] [--embedding <Vector>] [--langCode <String>] [--metadata <JSON>]
csdk platform-agent-resource-chunk update --id <UUID> [--body <String>] [--chunkIndex <Int>] [--embedding <Vector>] [--langCode <String>] [--metadata <JSON>] [--platformAgentResourceId <UUID>]
csdk platform-agent-resource-chunk delete --id <UUID>
```

## Examples

### List platformAgentResourceChunk records

```bash
csdk platform-agent-resource-chunk list
```

### List platformAgentResourceChunk records with pagination

```bash
csdk platform-agent-resource-chunk list --limit 10 --offset 0
```

### List platformAgentResourceChunk records with cursor pagination

```bash
csdk platform-agent-resource-chunk list --limit 10 --after <cursor>
```

### Find first matching platformAgentResourceChunk

```bash
csdk platform-agent-resource-chunk find-first --where.id.equalTo <value>
```

### List platformAgentResourceChunk records with field selection

```bash
csdk platform-agent-resource-chunk list --select id,id
```

### List platformAgentResourceChunk records with filtering and ordering

```bash
csdk platform-agent-resource-chunk list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-agent-resource-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select body,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk search "semantic query" --auto-embed --select body,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk list --where.embedding.vector "semantic query" --auto-embed --select body,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource-chunk update --embedding "new text to embed" --auto-embed
```

### Fuzzy search via trigram similarity (`trgmBody`)

```bash
csdk platform-agent-resource-chunk list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select body,bodyTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmLangCode`)

```bash
csdk platform-agent-resource-chunk list --where.trgmLangCode.value "approximate query" --where.trgmLangCode.threshold 0.3 --select body,langCodeTrgmSimilarity
```

### Full-text search via tsvector (`search`)

```bash
csdk platform-agent-resource-chunk list --where.search "search query" --select body,searchTsvRank
```

### Composite search (unifiedSearch dispatches to all text adapters)

```bash
csdk platform-agent-resource-chunk list --where.unifiedSearch "search query" --select body,bodyTrgmSimilarity,langCodeTrgmSimilarity,searchTsvRank,searchScore
```

### Search with pagination and field projection

```bash
csdk platform-agent-resource-chunk list --where.unifiedSearch "query" --limit 10 --select id,body,searchScore
csdk platform-agent-resource-chunk search "query" --limit 10 --select id,body,searchScore
```

### Create a platformAgentResourceChunk

```bash
csdk platform-agent-resource-chunk create --body <String> --platformAgentResourceId <UUID> [--chunkIndex <Int>] [--embedding <Vector>] [--langCode <String>] [--metadata <JSON>]
```

### Get a platformAgentResourceChunk by id

```bash
csdk platform-agent-resource-chunk get --id <value>
```
