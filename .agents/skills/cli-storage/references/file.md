# file

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for File records via csdk CLI

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Unified Search API fields:** `searchScore`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```bash
csdk file list
csdk file list --where.<field>.<op> <value> --orderBy <values>
csdk file list --limit 10 --after <cursor>
csdk file find-first --where.<field>.<op> <value>
csdk file search <query>
csdk file get --id <UUID>
csdk file update --id <UUID> [--actorId <UUID>] [--bucketId <UUID>] [--contentHash <String>] [--databaseId <UUID>] [--description <String>] [--embedding <Vector>] [--expiryEnqueuedAt <Datetime>] [--filename <String>] [--isPublic <Boolean>] [--key <String>] [--logicalKey <String>] [--mimeType <String>] [--previousVersionId <UUID>] [--promotedAt <Datetime>] [--rejectionReason <String>] [--size <BigInt>] [--status <FileStatus>] [--tags <String>] [--upload <Upload>]
csdk file delete --id <UUID>
```

## Examples

### List file records

```bash
csdk file list
```

### List file records with pagination

```bash
csdk file list --limit 10 --offset 0
```

### List file records with cursor pagination

```bash
csdk file list --limit 10 --after <cursor>
```

### Find first matching file

```bash
csdk file find-first --where.id.equalTo <value>
```

### List file records with field selection

```bash
csdk file list --select id,id
```

### List file records with filtering and ordering

```bash
csdk file list --where.id.equalTo <value> --orderBy ID_ASC
```

### Vector similarity search via `embedding` (manual vector)

```bash
# Pass a pre-computed vector array via dot-notation
csdk file list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select chunksError,embeddingVectorDistance
```

### Vector semantic search via `embedding` with --auto-embed

```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk file search "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk file list --where.embedding.vector "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
```

### Create/update with auto-embedded `embedding` via --auto-embed

```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk file create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk file update --embedding "new text to embed" --auto-embed
```

### Search with pagination and field projection

```bash
csdk file list --where.unifiedSearch "query" --limit 10 --select id,chunksError,searchScore
csdk file search "query" --limit 10 --select id,chunksError,searchScore
```

### Get a file by id

```bash
csdk file get --id <value>
```
