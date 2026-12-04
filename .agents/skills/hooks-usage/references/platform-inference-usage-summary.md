# platformInferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
usePlatformInferenceUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } } })
usePlatformInferenceUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } } })
useCreatePlatformInferenceUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformInferenceUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformInferenceUsageSummaryMutation({})
```

## Examples

### List all platformInferenceUsageSummaries

```typescript
const { data, isLoading } = usePlatformInferenceUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});
```

### Create a platformInferenceUsageSummary

```typescript
const { mutate } = useCreatePlatformInferenceUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' });
```
