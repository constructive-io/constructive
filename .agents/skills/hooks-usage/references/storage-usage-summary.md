# storageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated storage usage summary rollup with peak consumption and operation counts

## Usage

```typescript
useStorageUsageSummariesQuery({ selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } } })
useStorageUsageSummaryQuery({ id: '<UUID>', selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } } })
useCreateStorageUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdateStorageUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeleteStorageUsageSummaryMutation({})
```

## Examples

### List all storageUsageSummaries

```typescript
const { data, isLoading } = useStorageUsageSummariesQuery({
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});
```

### Create a storageUsageSummary

```typescript
const { mutate } = useCreateStorageUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' });
```
