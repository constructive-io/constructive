# platformRefusalLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches

## Usage

```typescript
usePlatformRefusalLogsQuery({ selection: { fields: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } } })
usePlatformRefusalLogQuery({ id: '<UUID>', selection: { fields: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } } })
useCreatePlatformRefusalLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformRefusalLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformRefusalLogMutation({})
```

## Examples

### List all platformRefusalLogs

```typescript
const { data, isLoading } = usePlatformRefusalLogsQuery({
  selection: { fields: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } },
});
```

### Create a platformRefusalLog

```typescript
const { mutate } = useCreatePlatformRefusalLogMutation({
  selection: { fields: { id: true } },
});
mutate({ count: '<BigInt>', databaseId: '<UUID>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', minuteBucket: '<Datetime>', reason: '<String>', routeKey: '<String>', sourceBucket: '<String>' });
```
