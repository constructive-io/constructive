# platformDbQueryStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned log of query execution time from pg_stat_statements

## Usage

```typescript
usePlatformDbQueryStatsUsageLogsQuery({ selection: { fields: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } } })
usePlatformDbQueryStatsUsageLogQuery({ id: '<UUID>', selection: { fields: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } } })
useCreatePlatformDbQueryStatsUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformDbQueryStatsUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformDbQueryStatsUsageLogMutation({})
```

## Examples

### List all platformDbQueryStatsUsageLogs

```typescript
const { data, isLoading } = usePlatformDbQueryStatsUsageLogsQuery({
  selection: { fields: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } },
});
```

### Create a platformDbQueryStatsUsageLog

```typescript
const { mutate } = useCreatePlatformDbQueryStatsUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ capturedAt: '<Datetime>', databaseId: '<UUID>', readTimeMs: '<BigFloat>', writeTimeMs: '<BigFloat>' });
```
