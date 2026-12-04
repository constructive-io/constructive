# computeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
useComputeUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } } })
useComputeUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } } })
useCreateComputeUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdateComputeUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeleteComputeUsageSummaryMutation({})
```

## Examples

### List all computeUsageSummaries

```typescript
const { data, isLoading } = useComputeUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});
```

### Create a computeUsageSummary

```typescript
const { mutate } = useCreateComputeUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' });
```
