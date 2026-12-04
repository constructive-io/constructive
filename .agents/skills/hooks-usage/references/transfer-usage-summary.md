# transferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
useTransferUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } } })
useTransferUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } } })
useCreateTransferUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdateTransferUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeleteTransferUsageSummaryMutation({})
```

## Examples

### List all transferUsageSummaries

```typescript
const { data, isLoading } = useTransferUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});
```

### Create a transferUsageSummary

```typescript
const { mutate } = useCreateTransferUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' });
```
