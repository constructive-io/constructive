# platformTransferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
usePlatformTransferUsageSummariesQuery({ selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } } })
usePlatformTransferUsageSummaryQuery({ id: '<UUID>', selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } } })
useCreatePlatformTransferUsageSummaryMutation({ selection: { fields: { id: true } } })
useUpdatePlatformTransferUsageSummaryMutation({ selection: { fields: { id: true } } })
useDeletePlatformTransferUsageSummaryMutation({})
```

## Examples

### List all platformTransferUsageSummaries

```typescript
const { data, isLoading } = usePlatformTransferUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});
```

### Create a platformTransferUsageSummary

```typescript
const { mutate } = useCreatePlatformTransferUsageSummaryMutation({
  selection: { fields: { id: true } },
});
mutate({ databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' });
```
