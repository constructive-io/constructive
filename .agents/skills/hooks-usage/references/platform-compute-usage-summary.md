# platformComputeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
usePlatformComputeUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } } })
usePlatformComputeUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } } })
useCreatePlatformComputeUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformComputeUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformComputeUsageSummaryMutation({})
```

## Examples

### List all platformComputeUsageSummaries

```typescript
const { data, isLoading } = usePlatformComputeUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});
```

### Create a platformComputeUsageSummary

```typescript
const { mutate } = useCreatePlatformComputeUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' });
```
