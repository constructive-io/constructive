# platformDbTableStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated per-table statistics usage summary rollup

## Usage

```typescript
usePlatformDbTableStatsUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } } })
usePlatformDbTableStatsUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } } })
useCreatePlatformDbTableStatsUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformDbTableStatsUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformDbTableStatsUsageSummaryMutation({})
```

## Examples

### List all platformDbTableStatsUsageSummaries

```typescript
const { data, isLoading } = usePlatformDbTableStatsUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } },
});
```

### Create a platformDbTableStatsUsageSummary

```typescript
const { mutate } = useCreatePlatformDbTableStatsUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', maxReads: '<BigInt>', maxSizeBytes: '<BigInt>', maxWrites: '<BigInt>', sampleCount: '<Int>', schemaName: '<String>', tableName: '<String>' });
```
