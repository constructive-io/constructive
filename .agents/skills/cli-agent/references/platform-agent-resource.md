# platformAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentResource records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Unified Search API fields:** `allowedToolsTrgmSimilarity`, `argumentHintTrgmSimilarity`, `bodyTrgmSimilarity`, `compatibilityTrgmSimilarity`, `descriptionTrgmSimilarity`, `embeddingModelTrgmSimilarity`, `kindTrgmSimilarity`, `licenseTrgmSimilarity`, `search`, `searchScore`, `searchTsvRank`, `titleTrgmSimilarity`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```bash
csdk platform-agent-resource list
csdk platform-agent-resource list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-resource list --limit 10 --after <cursor>
csdk platform-agent-resource find-first --where.<field>.<op> <value>
csdk platform-agent-resource search <query>
csdk platform-agent-resource get --id <UUID>
csdk platform-agent-resource create --body <String> --slug <String> --title <String> [--allowedTools <String>] [--alwaysOn <Boolean>] [--archivedAt <Datetime>] [--argumentHint <String>] [--compatibility <String>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--disableModelInvocation <Boolean>] [--embedding <Vector>] [--isActive <Boolean>] [--isArchived <Boolean>] [--keywords <String>] [--kind <String>] [--license <String>] [--metadata <JSON>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource update --id <UUID> [--allowedTools <String>] [--alwaysOn <Boolean>] [--archivedAt <Datetime>] [--argumentHint <String>] [--body <String>] [--compatibility <String>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--disableModelInvocation <Boolean>] [--embedding <Vector>] [--isActive <Boolean>] [--isArchived <Boolean>] [--keywords <String>] [--kind <String>] [--license <String>] [--metadata <JSON>] [--slug <String>] [--title <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource delete --id <UUID>
```

## Examples

### List platformAgentResource records

```bash
csdk platform-agent-resource list
```

### List platformAgentResource records with pagination

```bash
csdk platform-agent-resource list --limit 10 --offset 0
```

### List platformAgentResource records with cursor pagination

```bash
csdk platform-agent-resource list --limit 10 --after <cursor>
```

### Find first matching platformAgentResource

```bash
csdk platform-agent-resource find-first --where.id.equalTo <value>
```

### List platformAgentResource records with field selection

```bash
csdk platform-agent-resource list --select id,id
```

### List platformAgentResource records with filtering and ordering

```bash
csdk platform-agent-resource list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-agent-resource list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select title,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource search "semantic query" --auto-embed --select title,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource list --where.embedding.vector "semantic query" --auto-embed --select title,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-agent-resource update --embedding "new text to embed" --auto-embed
```

### Fuzzy search via trigram similarity (`trgmAllowedTools`)

```bash
csdk platform-agent-resource list --where.trgmAllowedTools.value "approximate query" --where.trgmAllowedTools.threshold 0.3 --select title,allowedToolsTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmArgumentHint`)

```bash
csdk platform-agent-resource list --where.trgmArgumentHint.value "approximate query" --where.trgmArgumentHint.threshold 0.3 --select title,argumentHintTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmBody`)

```bash
csdk platform-agent-resource list --where.trgmBody.value "approximate query" --where.trgmBody.threshold 0.3 --select title,bodyTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmCompatibility`)

```bash
csdk platform-agent-resource list --where.trgmCompatibility.value "approximate query" --where.trgmCompatibility.threshold 0.3 --select title,compatibilityTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmDescription`)

```bash
csdk platform-agent-resource list --where.trgmDescription.value "approximate query" --where.trgmDescription.threshold 0.3 --select title,descriptionTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmEmbeddingModel`)

```bash
csdk platform-agent-resource list --where.trgmEmbeddingModel.value "approximate query" --where.trgmEmbeddingModel.threshold 0.3 --select title,embeddingModelTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmKind`)

```bash
csdk platform-agent-resource list --where.trgmKind.value "approximate query" --where.trgmKind.threshold 0.3 --select title,kindTrgmSimilarity
```

### Fuzzy search via trigram similarity (`trgmLicense`)

```bash
csdk platform-agent-resource list --where.trgmLicense.value "approximate query" --where.trgmLicense.threshold 0.3 --select title,licenseTrgmSimilarity
```

### Full-text search via tsvector (`search`)

```bash
csdk platform-agent-resource list --where.search "search query" --select title,searchTsvRank
```

### Fuzzy search via trigram similarity (`trgmTitle`)

```bash
csdk platform-agent-resource list --where.trgmTitle.value "approximate query" --where.trgmTitle.threshold 0.3 --select title,titleTrgmSimilarity
```

### Composite search (unifiedSearch dispatches to all text adapters)

```bash
csdk platform-agent-resource list --where.unifiedSearch "search query" --select title,allowedToolsTrgmSimilarity,argumentHintTrgmSimilarity,bodyTrgmSimilarity,compatibilityTrgmSimilarity,descriptionTrgmSimilarity,embeddingModelTrgmSimilarity,kindTrgmSimilarity,licenseTrgmSimilarity,searchTsvRank,searchScore,titleTrgmSimilarity
```

### Search with pagination and field projection

```bash
csdk platform-agent-resource list --where.unifiedSearch "query" --limit 10 --select id,title,searchScore
csdk platform-agent-resource search "query" --limit 10 --select id,title,searchScore
```

### Create a platformAgentResource

```bash
csdk platform-agent-resource create --body <String> --slug <String> --title <String> [--allowedTools <String>] [--alwaysOn <Boolean>] [--archivedAt <Datetime>] [--argumentHint <String>] [--compatibility <String>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--disableModelInvocation <Boolean>] [--embedding <Vector>] [--isActive <Boolean>] [--isArchived <Boolean>] [--keywords <String>] [--kind <String>] [--license <String>] [--metadata <JSON>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a platformAgentResource by id

```bash
csdk platform-agent-resource get --id <value>
```
