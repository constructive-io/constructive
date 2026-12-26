# platformFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformFile records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Unified Search API fields:** `searchScore`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```bash
csdk platform-file list
csdk platform-file list --where.<field>.<op> <value> --orderBy <values>
csdk platform-file list --limit 10 --after <cursor>
csdk platform-file find-first --where.<field>.<op> <value>
csdk platform-file search <query>
csdk platform-file get --id <UUID>
csdk platform-file update --id <UUID> [--actorId <UUID>] [--bucketId <UUID>] [--contentHash <String>] [--description <String>] [--embedding <Vector>] [--expiryEnqueuedAt <Datetime>] [--filename <String>] [--isPublic <Boolean>] [--key <String>] [--logicalKey <String>] [--mimeType <String>] [--previousVersionId <UUID>] [--promotedAt <Datetime>] [--rejectionReason <String>] [--size <BigInt>] [--status <FileStatus>] [--tags <String>] [--upload <Upload>]
csdk platform-file delete --id <UUID>
```

## Examples

### List platformFile records

```bash
csdk platform-file list
```

### List platformFile records with pagination

```bash
csdk platform-file list --limit 10 --offset 0
```

### List platformFile records with cursor pagination

```bash
csdk platform-file list --limit 10 --after <cursor>
```

### Find first matching platformFile

```bash
csdk platform-file find-first --where.id.equalTo <value>
```

### List platformFile records with field selection

```bash
csdk platform-file list --select id,id
```

### List platformFile records with filtering and ordering

```bash
csdk platform-file list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-file list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select chunksError,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-file search "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-file list --where.embedding.vector "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-file create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-file update --embedding "new text to embed" --auto-embed
```

### Search with pagination and field projection

```bash
csdk platform-file list --where.unifiedSearch "query" --limit 10 --select id,chunksError,searchScore
csdk platform-file search "query" --limit 10 --select id,chunksError,searchScore
```

### Get a platformFile by id

```bash
csdk platform-file get --id <value>
```
