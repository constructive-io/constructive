# platformFilesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformFilesChunk records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

## Usage

```bash
csdk platform-files-chunk list
csdk platform-files-chunk list --where.<field>.<op> <value> --orderBy <values>
csdk platform-files-chunk list --limit 10 --after <cursor>
csdk platform-files-chunk find-first --where.<field>.<op> <value>
csdk platform-files-chunk search <query>
csdk platform-files-chunk get --id <UUID>
csdk platform-files-chunk update --id <UUID> [--actorId <UUID>] [--artifactId <UUID>] [--chunkIndex <Int>] [--content <String>] [--embedding <Vector>] [--embeddingVectorDistance <Float>] [--isPublic <Boolean>] [--langCode <String>] [--metadata <JSON>] [--platformFilesId <UUID>] [--searchScore <Float>]
csdk platform-files-chunk delete --id <UUID>
```

## Examples

### List platformFilesChunk records

```bash
csdk platform-files-chunk list
```

### List platformFilesChunk records with pagination

```bash
csdk platform-files-chunk list --limit 10 --offset 0
```

### List platformFilesChunk records with cursor pagination

```bash
csdk platform-files-chunk list --limit 10 --after <cursor>
```

### Find first matching platformFilesChunk

```bash
csdk platform-files-chunk find-first --where.id.equalTo <value>
```

### List platformFilesChunk records with field selection

```bash
csdk platform-files-chunk list --select id,id
```

### List platformFilesChunk records with filtering and ordering

```bash
csdk platform-files-chunk list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-files-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select content,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk search "semantic query" --auto-embed --select content,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk list --where.embedding.vector "semantic query" --auto-embed --select content,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk update --embedding "new text to embed" --auto-embed
```

### Search with pagination and field projection

```bash
csdk platform-files-chunk list --where.unifiedSearch "query" --limit 10 --select id,content,searchScore
csdk platform-files-chunk search "query" --limit 10 --select id,content,searchScore
```

### Get a platformFilesChunk by id

```bash
csdk platform-files-chunk get --id <value>
```
