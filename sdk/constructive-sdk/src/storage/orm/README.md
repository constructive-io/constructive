# ORM Client

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { createClient } from './orm';

const db = createClient({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});
```

## Models

| Model | Operations |
|-------|------------|
| `bucket` | findMany, findOne, create, update, delete |
| `file` | findMany, findOne, update, delete |
| `platformBucket` | findMany, findOne, create, update, delete |
| `platformFile` | findMany, findOne, update, delete |

## Table Operations

### `db.bucket`

CRUD operations for Bucket records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `allowCustomKeys` | Boolean | Yes |
| `allowedMimeTypes` | String | Yes |
| `allowedOrigins` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `destinationBucketId` | UUID | Yes |
| `id` | UUID | No |
| `isPublic` | Boolean | Yes |
| `key` | String | Yes |
| `maxBulkFiles` | Int | No |
| `maxFileSize` | BigInt | Yes |
| `physicalName` | String | Yes |
| `provisionRequestedAt` | Datetime | Yes |
| `stagingTtl` | Interval | Yes |
| `tags` | String | Yes |
| `type` | BucketType | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all bucket records
const items = await db.bucket.findMany({ select: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, databaseId: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.bucket.findOne({ id: '<UUID>', select: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, databaseId: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } }).execute();

// Create
const created = await db.bucket.create({ data: { actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', databaseId: '<UUID>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' }, select: { id: true } }).execute();

// Update
const updated = await db.bucket.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.bucket.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.file`

CRUD operations for File records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bucketId` | UUID | Yes |
| `contentHash` | String | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `description` | String | Yes |
| `downloadUrl` | String | No |
| `expiryEnqueuedAt` | Datetime | Yes |
| `filePath` | String | No |
| `filename` | String | Yes |
| `id` | UUID | No |
| `isPublic` | Boolean | Yes |
| `key` | String | Yes |
| `logicalKey` | String | Yes |
| `mimeType` | String | Yes |
| `previousVersionId` | UUID | Yes |
| `promotedAt` | Datetime | Yes |
| `rejectionReason` | String | Yes |
| `size` | BigInt | Yes |
| `status` | FileStatus | Yes |
| `tags` | String | Yes |
| `updatedAt` | Datetime | No |
| `upload` | ConstructiveInternalTypeUpload | Yes |
| `uploadUrl` | String | No |
| `uploadVersions` | FileVersion | No |

**Operations:**

```typescript
// List all file records
const items = await db.file.findMany({ select: { actorId: true, bucketId: true, contentHash: true, createdAt: true, databaseId: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } }).execute();

// Get one by id
const item = await db.file.findOne({ id: '<UUID>', select: { actorId: true, bucketId: true, contentHash: true, createdAt: true, databaseId: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } }).execute();

// Update
const updated = await db.file.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.file.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformBucket`

CRUD operations for PlatformBucket records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `allowCustomKeys` | Boolean | Yes |
| `allowedMimeTypes` | String | Yes |
| `allowedOrigins` | String | Yes |
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `destinationBucketId` | UUID | Yes |
| `id` | UUID | No |
| `isPublic` | Boolean | Yes |
| `key` | String | Yes |
| `maxBulkFiles` | Int | No |
| `maxFileSize` | BigInt | Yes |
| `physicalName` | String | Yes |
| `provisionRequestedAt` | Datetime | Yes |
| `stagingTtl` | Interval | Yes |
| `tags` | String | Yes |
| `type` | BucketType | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all platformBucket records
const items = await db.platformBucket.findMany({ select: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.platformBucket.findOne({ id: '<UUID>', select: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } }).execute();

// Create
const created = await db.platformBucket.create({ data: { actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformBucket.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformBucket.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformFile`

CRUD operations for PlatformFile records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bucketId` | UUID | Yes |
| `contentHash` | String | Yes |
| `createdAt` | Datetime | No |
| `description` | String | Yes |
| `downloadUrl` | String | No |
| `expiryEnqueuedAt` | Datetime | Yes |
| `filePath` | String | No |
| `filename` | String | Yes |
| `id` | UUID | No |
| `isPublic` | Boolean | Yes |
| `key` | String | Yes |
| `logicalKey` | String | Yes |
| `mimeType` | String | Yes |
| `previousVersionId` | UUID | Yes |
| `promotedAt` | Datetime | Yes |
| `rejectionReason` | String | Yes |
| `size` | BigInt | Yes |
| `status` | FileStatus | Yes |
| `tags` | String | Yes |
| `updatedAt` | Datetime | No |
| `upload` | ConstructiveInternalTypeUpload | Yes |
| `uploadUrl` | String | No |
| `uploadVersions` | FileVersion | No |

**Operations:**

```typescript
// List all platformFile records
const items = await db.platformFile.findMany({ select: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } }).execute();

// Get one by id
const item = await db.platformFile.findOne({ id: '<UUID>', select: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } }).execute();

// Update
const updated = await db.platformFile.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformFile.delete({ where: { id: '<UUID>' } }).execute();
```

## Custom Operations

### `db.query.embedText`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

```typescript
const result = await db.query.embedText({ text: '<String>' }).execute();
```

### `db.query.ragQuery`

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

```typescript
const result = await db.query.ragQuery({ contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }).execute();
```

### `db.mutation.filesRename`

filesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | FilesRenameInput (required) |

```typescript
const result = await db.mutation.filesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }).execute();
```

### `db.mutation.platformFilesRename`

platformFilesRename

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | PlatformFilesRenameInput (required) |

```typescript
const result = await db.mutation.platformFilesRename({ input: { fileId: '<UUID>', newFilename: '<String>' } }).execute();
```

### `db.mutation.provisionBucket`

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

```typescript
const result = await db.mutation.provisionBucket({ input: { bucketKey: '<String>', ownerId: '<UUID>' } }).execute();
```

### `db.mutation.uploadFile`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadFileInput (required) |

```typescript
const result = await db.mutation.uploadFile({ input: '<UploadFileInput>' }).execute();
```

### `db.mutation.uploadFiles`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadFileBulkInput (required) |

```typescript
const result = await db.mutation.uploadFiles({ input: { bucketKey: '<String>', databaseId: '<UUID>', files: '<UploadFileBulkFileInput>', isPublic: '<Boolean>' } }).execute();
```

### `db.mutation.uploadPlatformFile`

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadPlatformFileInput (required) |

```typescript
const result = await db.mutation.uploadPlatformFile({ input: '<UploadPlatformFileInput>' }).execute();
```

### `db.mutation.uploadPlatformFiles`

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UploadPlatformFileBulkInput (required) |

```typescript
const result = await db.mutation.uploadPlatformFiles({ input: { bucketKey: '<String>', files: '<UploadPlatformFileBulkFileInput>', isPublic: '<Boolean>' } }).execute();
```
