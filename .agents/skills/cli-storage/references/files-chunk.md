# filesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for FilesChunk records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

## Usage

```bash
csdk files-chunk list
csdk files-chunk list --where.<field>.<op> <value> --orderBy <values>
csdk files-chunk list --limit 10 --after <cursor>
csdk files-chunk find-first --where.<field>.<op> <value>
csdk files-chunk search <query>
csdk files-chunk get --id <UUID>
csdk files-chunk update --id <UUID> [--actorId <UUID>] [--artifactId <UUID>] [--chunkIndex <Int>] [--content <String>] [--databaseId <UUID>] [--embedding <Vector>] [--embeddingVectorDistance <Float>] [--filesId <UUID>] [--isPublic <Boolean>] [--langCode <String>] [--metadata <JSON>] [--searchScore <Float>]
csdk files-chunk delete --id <UUID>
```

## Examples

### List filesChunk records

```bash
csdk files-chunk list
```

### List filesChunk records with pagination

```bash
csdk files-chunk list --limit 10 --offset 0
```

### List filesChunk records with cursor pagination

```bash
csdk files-chunk list --limit 10 --after <cursor>
```

### Find first matching filesChunk

```bash
csdk files-chunk find-first --where.id.equalTo <value>
```

### List filesChunk records with field selection

```bash
csdk files-chunk list --select id,id
```

### List filesChunk records with filtering and ordering

```bash
csdk files-chunk list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk files-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select content,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk files-chunk search "semantic query" --auto-embed --select content,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk files-chunk list --where.embedding.vector "semantic query" --auto-embed --select content,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk files-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk files-chunk update --embedding "new text to embed" --auto-embed
```

### Search with pagination and field projection

```bash
csdk files-chunk list --where.unifiedSearch "query" --limit 10 --select id,content,searchScore
csdk files-chunk search "query" --limit 10 --select id,content,searchScore
```

### Get a filesChunk by id

```bash
csdk files-chunk get --id <value>
```
