# orgFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Individual file records within buckets, with immutable identity fields and mutable metadata

## Usage

```typescript
useOrgFilesQuery({ selection: { fields: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, ownerId: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } } })
useOrgFileQuery({ id: '<UUID>', selection: { fields: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, ownerId: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } } })
useUpdateOrgFileMutation({ selection: { fields: { id: true } } })
useDeleteOrgFileMutation({})
```

## Examples

### List all orgFiles

```typescript
const { data, isLoading } = useOrgFilesQuery({
  selection: { fields: { actorId: true, bucketId: true, contentHash: true, createdAt: true, description: true, expiryEnqueuedAt: true, filePath: true, filename: true, id: true, isPublic: true, key: true, logicalKey: true, mimeType: true, ownerId: true, previousVersionId: true, promotedAt: true, rejectionReason: true, size: true, status: true, tags: true, updatedAt: true, upload: true } },
});
```
