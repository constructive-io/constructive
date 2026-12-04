# platformDbQueryStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated query execution time usage summary rollup

## Usage

```typescript
usePlatformDbQueryStatsUsageSummariesQuery({ selection: { fields: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } } })
usePlatformDbQueryStatsUsageSummaryQuery({ id: '<UUID>', selection: { fields: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } } })
useCreatePlatformDbQueryStatsUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformDbQueryStatsUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformDbQueryStatsUsageSummaryMutation({})
```

## Examples

### List all platformDbQueryStatsUsageSummaries

```typescript
const { data, isLoading } = usePlatformDbQueryStatsUsageSummariesQuery({
  selection: { fields: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } },
});
```

### Create a platformDbQueryStatsUsageSummary

```typescript
const { mutate } = useCreatePlatformDbQueryStatsUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ avgReadTimeMs: '<BigFloat>', avgWriteTimeMs: '<BigFloat>', databaseId: '<UUID>', date: '<Date>', maxReadTimeMs: '<BigFloat>', maxWriteTimeMs: '<BigFloat>', sampleCount: '<Int>' });
```
