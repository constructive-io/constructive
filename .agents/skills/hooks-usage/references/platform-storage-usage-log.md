# platformStorageUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of object storage operations with per-entity usage snapshots

## Usage

```typescript
usePlatformStorageUsageLogsQuery({ selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } } })
usePlatformStorageUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } } })
useCreatePlatformStorageUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformStorageUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformStorageUsageLogMutation({})
```

## Examples

### List all platformStorageUsageLogs

```typescript
const { data, isLoading } = usePlatformStorageUsageLogsQuery({
  selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } },
});
```

### Create a platformStorageUsageLog

```typescript
const { mutate } = useCreatePlatformStorageUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' });
```
