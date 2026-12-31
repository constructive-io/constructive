# csdk CLI

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```bash
# Create a context pointing at your GraphQL endpoint
csdk context create production --endpoint <graphql-endpoint>

# Set the active context
csdk context use production

# Authenticate
csdk auth set-token <your-token>
```

## Commands

| Command | Description |
|---------|-------------|
| `context` | Manage API contexts (endpoints) |
| `auth` | Manage authentication tokens |
| `config` | Manage config key-value store (per-context) |
| `bucket` | bucket CRUD operations |
| `file` | file CRUD operations |
| `files-artifact` | filesArtifact CRUD operations |
| `files-chunk` | filesChunk CRUD operations |
| `org-bucket` | orgBucket CRUD operations |
| `org-file` | orgFile CRUD operations |
| `platform-bucket` | platformBucket CRUD operations |
| `platform-file` | platformFile CRUD operations |
| `platform-files-artifact` | platformFilesArtifact CRUD operations |
| `platform-files-chunk` | platformFilesChunk CRUD operations |
| `embed-text` | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `rag-query` | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `files-rename` | filesRename |
| `org-files-rename` | orgFilesRename |
| `platform-files-rename` | platformFilesRename |
| `provision-bucket` | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `upload-file` | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `upload-files` | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `upload-org-file` | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `upload-org-files` | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `upload-platform-file` | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `upload-platform-files` | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `upload-platform-site-files` | uploadPlatformSiteFiles |
| `upload-site-files` | uploadSiteFiles |

## Infrastructure Commands

### `context`

Manage named API contexts (kubectl-style).

| Subcommand | Description |
|------------|-------------|
| `create <name> --endpoint <url>` | Create a new context |
| `list` | List all contexts |
| `use <name>` | Set the active context |
| `current` | Show current context |
| `delete <name>` | Delete a context |

Configuration is stored at `~/.csdk/config/`.

### `auth`

Manage authentication tokens per context.

| Subcommand | Description |
|------------|-------------|
| `set-token <token>` | Store bearer token for current context |
| `status` | Show auth status across all contexts |
| `logout` | Remove credentials for current context |

### `config`

Manage per-context key-value configuration variables.

| Subcommand | Description |
|------------|-------------|
| `get <key>` | Get a config value |
| `set <key> <value>` | Set a config value |
| `list` | List all config values |
| `delete <key>` | Delete a config value |

Variables are scoped to the active context and stored at `~/.csdk/config/`.

## Table Commands

### `bucket`

CRUD operations for Bucket records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all bucket records |
| `find-first` | Find first matching bucket record |
| `get` | Get a bucket by id |
| `create` | Create a new bucket |
| `update` | Update an existing bucket |
| `delete` | Delete a bucket |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `allowCustomKeys` | Boolean |
| `allowedMimeTypes` | String |
| `allowedOrigins` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `description` | String |
| `destinationBucketId` | UUID |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `maxBulkFiles` | Int |
| `maxFileSize` | BigInt |
| `physicalName` | String |
| `provisionRequestedAt` | Datetime |
| `stagingTtl` | Interval |
| `tags` | String |
| `type` | BucketType |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `databaseId`, `key`
**Optional create fields (backend defaults):** `allowCustomKeys`, `allowedMimeTypes`, `allowedOrigins`, `description`, `destinationBucketId`, `isPublic`, `maxFileSize`, `physicalName`, `provisionRequestedAt`, `stagingTtl`, `tags`, `type`

### `file`

CRUD operations for File records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all file records |
| `find-first` | Find first matching file record |
| `search <query>` | Search file records |
| `get` | Get a file by id |
| `update` | Update an existing file |
| `delete` | Delete a file |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bucketId` | UUID |
| `chunksCount` | Int |
| `chunksError` | String |
| `chunksStatus` | String |
| `contentHash` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `description` | String |
| `downloadUrl` | String |
| `embedding` | Vector |
| `embeddingModel` | String |
| `embeddingUpdatedAt` | Datetime |
| `embeddingVectorDistance` | Float |
| `expiryEnqueuedAt` | Datetime |
| `filePath` | String |
| `filename` | String |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `logicalKey` | String |
| `mimeType` | String |
| `previousVersionId` | UUID |
| `promotedAt` | Datetime |
| `rejectionReason` | String |
| `searchScore` | Float |
| `size` | BigInt |
| `status` | FileStatus |
| `tags` | String |
| `updatedAt` | Datetime |
| `upload` | Upload |
| `uploadUrl` | String |
| `uploadVersions` | FileVersion |

**Required create fields:** `actorId`, `bucketId`, `contentHash`, `databaseId`, `description`, `embedding`, `expiryEnqueuedAt`, `filename`, `isPublic`, `key`, `logicalKey`, `mimeType`, `previousVersionId`, `promotedAt`, `rejectionReason`, `size`, `status`, `tags`, `upload`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `searchScore`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk file list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select chunksError,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk file search "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk file list --where.embedding.vector "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk file create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk file update --embedding "new text to embed" --auto-embed
```

*Search with pagination and field projection:*
```bash
csdk file list --where.unifiedSearch "query" --limit 10 --select id,chunksError,searchScore
csdk file search "query" --limit 10 --select id,chunksError,searchScore
```


### `files-artifact`

CRUD operations for FilesArtifact records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all filesArtifact records |
| `find-first` | Find first matching filesArtifact record |
| `get` | Get a filesArtifact by id |
| `update` | Update an existing filesArtifact |
| `delete` | Delete a filesArtifact |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `content` | String |
| `createdAt` | Datetime |
| `data` | JSON |
| `databaseId` | UUID |
| `error` | String |
| `filesId` | UUID |
| `id` | UUID |
| `isPublic` | Boolean |
| `kind` | String |
| `langCode` | String |
| `model` | String |
| `name` | String |
| `paramsHash` | String |
| `producerVersion` | String |
| `provider` | String |
| `sourceContentHash` | String |
| `status` | ArtifactStatus |
| `taskIdentifier` | String |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `content`, `data`, `databaseId`, `error`, `filesId`, `isPublic`, `kind`, `langCode`, `model`, `name`, `paramsHash`, `producerVersion`, `provider`, `sourceContentHash`, `status`, `taskIdentifier`

### `files-chunk`

CRUD operations for FilesChunk records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all filesChunk records |
| `find-first` | Find first matching filesChunk record |
| `search <query>` | Search filesChunk records |
| `get` | Get a filesChunk by id |
| `update` | Update an existing filesChunk |
| `delete` | Delete a filesChunk |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifactId` | UUID |
| `chunkIndex` | Int |
| `content` | String |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `embedding` | Vector |
| `embeddingVectorDistance` | Float |
| `filesId` | UUID |
| `id` | UUID |
| `isPublic` | Boolean |
| `langCode` | String |
| `metadata` | JSON |
| `searchScore` | Float |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `artifactId`, `chunkIndex`, `content`, `databaseId`, `embedding`, `embeddingVectorDistance`, `filesId`, `isPublic`, `langCode`, `metadata`, `searchScore`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk files-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select content,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk files-chunk search "semantic query" --auto-embed --select content,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk files-chunk list --where.embedding.vector "semantic query" --auto-embed --select content,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk files-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk files-chunk update --embedding "new text to embed" --auto-embed
```

*Search with pagination and field projection:*
```bash
csdk files-chunk list --where.unifiedSearch "query" --limit 10 --select id,content,searchScore
csdk files-chunk search "query" --limit 10 --select id,content,searchScore
```


### `org-bucket`

CRUD operations for OrgBucket records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgBucket records |
| `find-first` | Find first matching orgBucket record |
| `get` | Get a orgBucket by id |
| `create` | Create a new orgBucket |
| `update` | Update an existing orgBucket |
| `delete` | Delete a orgBucket |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `allowCustomKeys` | Boolean |
| `allowedMimeTypes` | String |
| `allowedOrigins` | String |
| `createdAt` | Datetime |
| `description` | String |
| `destinationBucketId` | UUID |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `maxBulkFiles` | Int |
| `maxFileSize` | BigInt |
| `ownerId` | UUID |
| `physicalName` | String |
| `provisionRequestedAt` | Datetime |
| `stagingTtl` | Interval |
| `tags` | String |
| `type` | BucketType |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `key`, `ownerId`
**Optional create fields (backend defaults):** `allowCustomKeys`, `allowedMimeTypes`, `allowedOrigins`, `description`, `destinationBucketId`, `isPublic`, `maxFileSize`, `physicalName`, `provisionRequestedAt`, `stagingTtl`, `tags`, `type`

### `org-file`

CRUD operations for OrgFile records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgFile records |
| `find-first` | Find first matching orgFile record |
| `get` | Get a orgFile by id |
| `update` | Update an existing orgFile |
| `delete` | Delete a orgFile |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bucketId` | UUID |
| `contentHash` | String |
| `createdAt` | Datetime |
| `description` | String |
| `downloadUrl` | String |
| `expiryEnqueuedAt` | Datetime |
| `filePath` | String |
| `filename` | String |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `logicalKey` | String |
| `mimeType` | String |
| `ownerId` | UUID |
| `previousVersionId` | UUID |
| `promotedAt` | Datetime |
| `rejectionReason` | String |
| `size` | BigInt |
| `status` | FileStatus |
| `tags` | String |
| `updatedAt` | Datetime |
| `upload` | Upload |
| `uploadUrl` | String |
| `uploadVersions` | FileVersion |

**Required create fields:** `actorId`, `bucketId`, `contentHash`, `description`, `expiryEnqueuedAt`, `filename`, `isPublic`, `key`, `logicalKey`, `mimeType`, `ownerId`, `previousVersionId`, `promotedAt`, `rejectionReason`, `size`, `status`, `tags`, `upload`

### `platform-bucket`

CRUD operations for PlatformBucket records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformBucket records |
| `find-first` | Find first matching platformBucket record |
| `get` | Get a platformBucket by id |
| `create` | Create a new platformBucket |
| `update` | Update an existing platformBucket |
| `delete` | Delete a platformBucket |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `allowCustomKeys` | Boolean |
| `allowedMimeTypes` | String |
| `allowedOrigins` | String |
| `createdAt` | Datetime |
| `description` | String |
| `destinationBucketId` | UUID |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `maxBulkFiles` | Int |
| `maxFileSize` | BigInt |
| `physicalName` | String |
| `provisionRequestedAt` | Datetime |
| `stagingTtl` | Interval |
| `tags` | String |
| `type` | BucketType |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `key`
**Optional create fields (backend defaults):** `allowCustomKeys`, `allowedMimeTypes`, `allowedOrigins`, `description`, `destinationBucketId`, `isPublic`, `maxFileSize`, `physicalName`, `provisionRequestedAt`, `stagingTtl`, `tags`, `type`

### `platform-file`

CRUD operations for PlatformFile records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformFile records |
| `find-first` | Find first matching platformFile record |
| `search <query>` | Search platformFile records |
| `get` | Get a platformFile by id |
| `update` | Update an existing platformFile |
| `delete` | Delete a platformFile |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bucketId` | UUID |
| `chunksCount` | Int |
| `chunksError` | String |
| `chunksStatus` | String |
| `contentHash` | String |
| `createdAt` | Datetime |
| `description` | String |
| `downloadUrl` | String |
| `embedding` | Vector |
| `embeddingModel` | String |
| `embeddingUpdatedAt` | Datetime |
| `embeddingVectorDistance` | Float |
| `expiryEnqueuedAt` | Datetime |
| `filePath` | String |
| `filename` | String |
| `id` | UUID |
| `isPublic` | Boolean |
| `key` | String |
| `logicalKey` | String |
| `mimeType` | String |
| `previousVersionId` | UUID |
| `promotedAt` | Datetime |
| `rejectionReason` | String |
| `searchScore` | Float |
| `size` | BigInt |
| `status` | FileStatus |
| `tags` | String |
| `updatedAt` | Datetime |
| `upload` | Upload |
| `uploadUrl` | String |
| `uploadVersions` | FileVersion |

**Required create fields:** `actorId`, `bucketId`, `contentHash`, `description`, `embedding`, `expiryEnqueuedAt`, `filename`, `isPublic`, `key`, `logicalKey`, `mimeType`, `previousVersionId`, `promotedAt`, `rejectionReason`, `size`, `status`, `tags`, `upload`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

> **Unified Search API fields:** `searchScore`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-file list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select chunksError,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-file search "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-file list --where.embedding.vector "semantic query" --auto-embed --select chunksError,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-file create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-file update --embedding "new text to embed" --auto-embed
```

*Search with pagination and field projection:*
```bash
csdk platform-file list --where.unifiedSearch "query" --limit 10 --select id,chunksError,searchScore
csdk platform-file search "query" --limit 10 --select id,chunksError,searchScore
```


### `platform-files-artifact`

CRUD operations for PlatformFilesArtifact records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformFilesArtifact records |
| `find-first` | Find first matching platformFilesArtifact record |
| `get` | Get a platformFilesArtifact by id |
| `update` | Update an existing platformFilesArtifact |
| `delete` | Delete a platformFilesArtifact |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `content` | String |
| `createdAt` | Datetime |
| `data` | JSON |
| `error` | String |
| `id` | UUID |
| `isPublic` | Boolean |
| `kind` | String |
| `langCode` | String |
| `model` | String |
| `name` | String |
| `paramsHash` | String |
| `platformFilesId` | UUID |
| `producerVersion` | String |
| `provider` | String |
| `sourceContentHash` | String |
| `status` | ArtifactStatus |
| `taskIdentifier` | String |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `content`, `data`, `error`, `isPublic`, `kind`, `langCode`, `model`, `name`, `paramsHash`, `platformFilesId`, `producerVersion`, `provider`, `sourceContentHash`, `status`, `taskIdentifier`

### `platform-files-chunk`

CRUD operations for PlatformFilesChunk records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformFilesChunk records |
| `find-first` | Find first matching platformFilesChunk record |
| `search <query>` | Search platformFilesChunk records |
| `get` | Get a platformFilesChunk by id |
| `update` | Update an existing platformFilesChunk |
| `delete` | Delete a platformFilesChunk |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `artifactId` | UUID |
| `chunkIndex` | Int |
| `content` | String |
| `createdAt` | Datetime |
| `embedding` | Vector |
| `embeddingVectorDistance` | Float |
| `id` | UUID |
| `isPublic` | Boolean |
| `langCode` | String |
| `metadata` | JSON |
| `platformFilesId` | UUID |
| `searchScore` | Float |
| `updatedAt` | Datetime |

**Required create fields:** `actorId`, `artifactId`, `chunkIndex`, `content`, `embedding`, `embeddingVectorDistance`, `isPublic`, `langCode`, `metadata`, `platformFilesId`, `searchScore`
> **pgvector embedding fields:** `embedding`
> High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance. Supports chunk-aware search: set `includeChunks: true` in VectorNearbyInput to transparently query across parent and chunk embeddings, returning the minimum distance.

**Search Examples:**

*Vector similarity search via `embedding` (manual vector):*
```bash
# Pass a pre-computed vector array via dot-notation
csdk platform-files-chunk list --where.embedding.vector '[0.1,0.2,0.3]' --where.embedding.distance 1.0 --select content,embeddingVectorDistance
```

*Vector semantic search via `embedding` with --auto-embed:*
```bash
# --auto-embed converts text to vectors using the configured embedder (e.g. Ollama nomic-embed-text)
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk search "semantic query" --auto-embed --select content,embeddingVectorDistance
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk list --where.embedding.vector "semantic query" --auto-embed --select content,embeddingVectorDistance
```

*Create/update with auto-embedded `embedding` via --auto-embed:*
```bash
# --auto-embed on create/update converts text strings in vector fields to embeddings before saving
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk create --embedding "text to embed" --auto-embed
EMBEDDER_PROVIDER=ollama csdk platform-files-chunk update --embedding "new text to embed" --auto-embed
```

*Search with pagination and field projection:*
```bash
csdk platform-files-chunk list --where.unifiedSearch "query" --limit 10 --select id,content,searchScore
csdk platform-files-chunk search "query" --limit 10 --select id,content,searchScore
```


## Custom Operations

### `embed-text`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--text` | String (required) |

### `rag-query`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--contextLimit` | Int |
  | `--minSimilarity` | Float |
  | `--prompt` | String (required) |
  | `--systemPrompt` | String |

### `files-rename`

filesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.fileId` | UUID |
  | `--input.newFilename` | String |

### `org-files-rename`

orgFilesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.fileId` | UUID |
  | `--input.newFilename` | String |

### `platform-files-rename`

platformFilesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.fileId` | UUID |
  | `--input.newFilename` | String |

### `provision-bucket`

Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String (required) |
  | `--input.ownerId` | UUID |

### `upload-file`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.contentHash` | String (required) |
  | `--input.contentType` | String (required) |
  | `--input.databaseId` | UUID |
  | `--input.filename` | String |
  | `--input.isPublic` | Boolean |
  | `--input.key` | String |
  | `--input.size` | Int (required) |

### `upload-files`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.databaseId` | UUID |
  | `--input.files` | UploadFileBulkFileInput (required) |
  | `--input.isPublic` | Boolean |

### `upload-org-file`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.contentHash` | String (required) |
  | `--input.contentType` | String (required) |
  | `--input.filename` | String |
  | `--input.isPublic` | Boolean |
  | `--input.key` | String |
  | `--input.ownerId` | UUID (required) |
  | `--input.size` | Int (required) |

### `upload-org-files`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.files` | UploadOrgFileBulkFileInput (required) |
  | `--input.isPublic` | Boolean |
  | `--input.ownerId` | UUID (required) |

### `upload-platform-file`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.contentHash` | String (required) |
  | `--input.contentType` | String (required) |
  | `--input.filename` | String |
  | `--input.isPublic` | Boolean |
  | `--input.key` | String |
  | `--input.size` | Int (required) |

### `upload-platform-files`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String |
  | `--input.files` | UploadPlatformFileBulkFileInput (required) |
  | `--input.isPublic` | Boolean |

### `upload-platform-site-files`

uploadPlatformSiteFiles

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.checkOnly` | Boolean |
  | `--input.files` | UploadPlatformSiteFileInput (required) |
  | `--input.siteId` | UUID (required) |

### `upload-site-files`

uploadSiteFiles

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.checkOnly` | Boolean |
  | `--input.files` | UploadSiteFileInput (required) |
  | `--input.siteId` | UUID (required) |

## Output

All commands output JSON to stdout. Pipe to `jq` for formatting:

```bash
csdk car list | jq '.[]'
csdk car get --id <uuid> | jq '.'
```

## Non-Interactive Mode

Use `--no-tty` to skip all interactive prompts (useful for scripts and CI):

```bash
csdk --no-tty car create --name "Sedan" --year 2024
```
