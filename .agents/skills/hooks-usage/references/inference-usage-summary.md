# inferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
useInferenceUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } } })
useInferenceUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } } })
useCreateInferenceUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdateInferenceUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeleteInferenceUsageSummaryMutation({})
```

## Examples

### List all inferenceUsageSummaries

```typescript
const { data, isLoading } = useInferenceUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});
```

### Create a inferenceUsageSummary

```typescript
const { mutate } = useCreateInferenceUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' });
```
