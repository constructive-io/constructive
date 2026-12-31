# React Query Hooks

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure } from './hooks';

configure({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});

const queryClient = new QueryClient();

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <YourApp />
    </QueryClientProvider>
  );
}
```

## Hooks

| Hook | Type | Description |
|------|------|-------------|
| `useBucketsQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `useBucketQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `useCreateBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useUpdateBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useDeleteBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useFilesQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useFileQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useUpdateFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useDeleteFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useFilesArtifactsQuery` | Query | Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language |
| `useFilesArtifactQuery` | Query | Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language |
| `useUpdateFilesArtifactMutation` | Mutation | Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language |
| `useDeleteFilesArtifactMutation` | Mutation | Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language |
| `useFilesChunksQuery` | Query | List all filesChunks |
| `useFilesChunkQuery` | Query | Get one filesChunk |
| `useUpdateFilesChunkMutation` | Mutation | Update a filesChunk |
| `useDeleteFilesChunkMutation` | Mutation | Delete a filesChunk |
| `useOrgBucketsQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `useOrgBucketQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `useCreateOrgBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useUpdateOrgBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useDeleteOrgBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useOrgFilesQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useOrgFileQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useUpdateOrgFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useDeleteOrgFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `usePlatformBucketsQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `usePlatformBucketQuery` | Query | Logical storage containers that group files with shared access policies and CDN behavior |
| `useCreatePlatformBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useUpdatePlatformBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `useDeletePlatformBucketMutation` | Mutation | Logical storage containers that group files with shared access policies and CDN behavior |
| `usePlatformFilesQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `usePlatformFileQuery` | Query | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useUpdatePlatformFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `useDeletePlatformFileMutation` | Mutation | Individual file records within buckets, with immutable identity fields and mutable metadata |
| `usePlatformFilesArtifactsQuery` | Query | Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language |
| `usePlatformFilesArtifactQuery` | Query | Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language |
| `useUpdatePlatformFilesArtifactMutation` | Mutation | Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language |
| `useDeletePlatformFilesArtifactMutation` | Mutation | Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language |
| `usePlatformFilesChunksQuery` | Query | List all platformFilesChunks |
| `usePlatformFilesChunkQuery` | Query | Get one platformFilesChunk |
| `useUpdatePlatformFilesChunkMutation` | Mutation | Update a platformFilesChunk |
| `useDeletePlatformFilesChunkMutation` | Mutation | Delete a platformFilesChunk |
| `useEmbedTextQuery` | Query | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `useRagQueryQuery` | Query | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `useFilesRenameMutation` | Mutation | filesRename |
| `useOrgFilesRenameMutation` | Mutation | orgFilesRename |
| `usePlatformFilesRenameMutation` | Mutation | platformFilesRename |
| `useProvisionBucketMutation` | Mutation | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `useUploadFileMutation` | Mutation | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `useUploadFilesMutation` | Mutation | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `useUploadOrgFileMutation` | Mutation | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `useUploadOrgFilesMutation` | Mutation | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `useUploadPlatformFileMutation` | Mutation | Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL. |
| `useUploadPlatformFilesMutation` | Mutation | Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call. |
| `useUploadPlatformSiteFilesMutation` | Mutation | uploadPlatformSiteFiles |
| `useUploadSiteFilesMutation` | Mutation | uploadSiteFiles |

## Table Hooks

### Bucket

```typescript
// List all buckets
const { data, isLoading } = useBucketsQuery({
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, databaseId: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Get one bucket
const { data: item } = useBucketQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, databaseId: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Create a bucket
const { mutate: create } = useCreateBucketMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', databaseId: '<UUID>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' });
```

### File

```typescript
// List all files
const { data, isLoading } = useFilesQuery({
  selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, databaseId: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

// Get one file
const { data: item } = useFileQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, databaseId: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

```

### FilesArtifact

```typescript
// List all filesArtifacts
const { data, isLoading } = useFilesArtifactsQuery({
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, databaseId: true, error: true, filesId: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});

// Get one filesArtifact
const { data: item } = useFilesArtifactQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, databaseId: true, error: true, filesId: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});

```

### FilesChunk

```typescript
// List all filesChunks
const { data, isLoading } = useFilesChunksQuery({
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, filesId: true, id: true, isPublic: true, langCode: true, metadata: true, searchScore: true, updatedAt: true } },
});

// Get one filesChunk
const { data: item } = useFilesChunkQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, databaseId: true, embedding: true, embeddingVectorDistance: true, filesId: true, id: true, isPublic: true, langCode: true, metadata: true, searchScore: true, updatedAt: true } },
});

```

### OrgBucket

```typescript
// List all orgBuckets
const { data, isLoading } = useOrgBucketsQuery({
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, ownerId: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Get one orgBucket
const { data: item } = useOrgBucketQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, ownerId: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Create a orgBucket
const { mutate: create } = useCreateOrgBucketMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', ownerId: '<UUID>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' });
```

### OrgFile

```typescript
// List all orgFiles
const { data, isLoading } = useOrgFilesQuery({
  selection: { fields: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, ownerId: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

// Get one orgFile
const { data: item } = useOrgFileQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, ownerId: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

```

### PlatformBucket

```typescript
// List all platformBuckets
const { data, isLoading } = usePlatformBucketsQuery({
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Get one platformBucket
const { data: item } = usePlatformBucketQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});

// Create a platformBucket
const { mutate: create } = useCreatePlatformBucketMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' });
```

### PlatformFile

```typescript
// List all platformFiles
const { data, isLoading } = usePlatformFilesQuery({
  selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

// Get one platformFile
const { data: item } = usePlatformFileQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});

```

### PlatformFilesArtifact

```typescript
// List all platformFilesArtifacts
const { data, isLoading } = usePlatformFilesArtifactsQuery({
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, error: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, platformFilesId: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});

// Get one platformFilesArtifact
const { data: item } = usePlatformFilesArtifactQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, content: true, createdAt: true, data: true, error: true, id: true, isPublic: true, kind: true, langCode: true, model: true, name: true, paramsHash: true, platformFilesId: true, producerVersion: true, provider: true, sourceContentHash: true, status: true, taskIdentifier: true, updatedAt: true } },
});

```

### PlatformFilesChunk

```typescript
// List all platformFilesChunks
const { data, isLoading } = usePlatformFilesChunksQuery({
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, isPublic: true, langCode: true, metadata: true, platformFilesId: true, searchScore: true, updatedAt: true } },
});

// Get one platformFilesChunk
const { data: item } = usePlatformFilesChunkQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, artifactId: true, chunkIndex: true, content: true, createdAt: true, embedding: true, embeddingVectorDistance: true, id: true, isPublic: true, langCode: true, metadata: true, platformFilesId: true, searchScore: true, updatedAt: true } },
});

```

## Custom Operation Hooks

### `useEmbedTextQuery`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

### `useRagQueryQuery`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `contextLimit` | Int |
  | `minSimilarity` | Float |
  | `prompt` | String (required) |
  | `systemPrompt` | String |

### `useFilesRenameMutation`

filesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | FilesRenameInput (required) |

### `useOrgFilesRenameMutation`

orgFilesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | OrgFilesRenameInput (required) |

### `usePlatformFilesRenameMutation`

platformFilesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformFilesRenameInput (required) |

### `useProvisionBucketMutation`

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
  | `input` | ProvisionBucketInput (required) |

### `useUploadFileMutation`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadFileInput (required) |

### `useUploadFilesMutation`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadFileBulkInput (required) |

### `useUploadOrgFileMutation`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadOrgFileInput (required) |

### `useUploadOrgFilesMutation`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadOrgFileBulkInput (required) |

### `useUploadPlatformFileMutation`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadPlatformFileInput (required) |

### `useUploadPlatformFilesMutation`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadPlatformFileBulkInput (required) |

### `useUploadPlatformSiteFilesMutation`

uploadPlatformSiteFiles

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadPlatformSiteFileBulkInput (required) |

### `useUploadSiteFilesMutation`

uploadSiteFiles

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadSiteFileBulkInput (required) |
