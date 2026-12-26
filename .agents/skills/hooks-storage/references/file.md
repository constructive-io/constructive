# file

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Individual file records within buckets, with immutable identity fields and mutable metadata

## Usage

```typescript
useFilesQuery({ selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, databaseId: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } } })
useFileQuery({ id: '<UUID>', selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, databaseId: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } } })
useUpdateFileMutation({ selection: { fields: { id: true } } })
useDeleteFileMutation({})
```

## Examples

### List all files

```typescript
const { data, isLoading } = useFilesQuery({
  selection: { fields: { actorId: true, bucketId: true, chunksCount: true, chunksError: true, chunksStatus: true, contentHash: true, createdAt: true, databaseId: true, description: true, embedding: true, embeddingModel: true, embeddingUpdatedAt: true, embeddingVectorDistance: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, previousVersionId: true, promotedAt: true, rejectionReason: true, searchScore: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});
```
