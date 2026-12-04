# platformRefusalUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks

## Usage

```typescript
usePlatformRefusalUsageSummariesQuery({ selection: { fields: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } } })
usePlatformRefusalUsageSummaryQuery({ id: '<UUID>', selection: { fields: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } } })
useCreatePlatformRefusalUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformRefusalUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformRefusalUsageSummaryMutation({})
```

## Examples

### List all platformRefusalUsageSummaries

```typescript
const { data, isLoading } = usePlatformRefusalUsageSummariesQuery({
  selection: { fields: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } },
});
```

### Create a platformRefusalUsageSummary

```typescript
const { mutate } = useCreatePlatformRefusalUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ count: '<BigInt>', databaseId: '<UUID>', date: '<Date>', distinctSources: '<Int>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', reason: '<String>', routeKey: '<String>' });
```
