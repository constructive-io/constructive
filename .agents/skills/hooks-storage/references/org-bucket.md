# orgBucket

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Logical storage containers that group files with shared access policies and CDN behavior

## Usage

```typescript
useOrgBucketsQuery({ selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, ownerId: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } } })
useOrgBucketQuery({ id: '<UUID>', selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, ownerId: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } } })
useCreateOrgBucketMutation({ selection: { fields: { id: true } } })
useUpdateOrgBucketMutation({ selection: { fields: { id: true } } })
useDeleteOrgBucketMutation({})
```

## Examples

### List all orgBuckets

```typescript
const { data, isLoading } = useOrgBucketsQuery({
  selection: { fields: { actorId: true, allowCustomKeys: true, allowedMimeTypes: true, allowedOrigins: true, createdAt: true, description: true, destinationBucketId: true, id: true, isPublic: true, key: true, maxBulkFiles: true, maxFileSize: true, ownerId: true, physicalName: true, provisionRequestedAt: true, stagingTtl: true, tags: true, type: true, updatedAt: true } },
});
```

### Create a orgBucket

```typescript
const { mutate } = useCreateOrgBucketMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', ownerId: '<UUID>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' });
```
