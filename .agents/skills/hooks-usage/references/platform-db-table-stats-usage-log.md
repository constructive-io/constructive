# platformDbTableStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables

## Usage

```typescript
usePlatformDbTableStatsUsageLogsQuery({ selection: { fields: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } } })
usePlatformDbTableStatsUsageLogQuery({ id: '<UUID>', selection: { fields: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } } })
useCreatePlatformDbTableStatsUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformDbTableStatsUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformDbTableStatsUsageLogMutation({})
```

## Examples

### List all platformDbTableStatsUsageLogs

```typescript
const { data, isLoading } = usePlatformDbTableStatsUsageLogsQuery({
  selection: { fields: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } },
});
```

### Create a platformDbTableStatsUsageLog

```typescript
const { mutate } = useCreatePlatformDbTableStatsUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ capturedAt: '<Datetime>', databaseId: '<UUID>', schemaName: '<String>', sizeBytes: '<BigInt>', tableName: '<String>', totalDeletes: '<BigInt>', totalReads: '<BigInt>', totalUpdates: '<BigInt>', totalWrites: '<BigInt>' });
```
