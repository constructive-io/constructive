# platformStorageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated storage usage summary rollup with peak consumption and operation counts

## Usage

```typescript
usePlatformStorageUsageSummariesQuery({ selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } } })
usePlatformStorageUsageSummaryQuery({ id: '<UUID>', selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } } })
useCreatePlatformStorageUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformStorageUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformStorageUsageSummaryMutation({})
```

## Examples

### List all platformStorageUsageSummaries

```typescript
const { data, isLoading } = usePlatformStorageUsageSummariesQuery({
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});
```

### Create a platformStorageUsageSummary

```typescript
const { mutate } = useCreatePlatformStorageUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' });
```
