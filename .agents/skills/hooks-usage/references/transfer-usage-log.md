# transferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking

## Usage

```typescript
useTransferUsageLogsQuery({ selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } } })
useTransferUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } } })
useCreateTransferUsageLogMutation({ selection: { fields: { id: true } } })
useUpdateTransferUsageLogMutation({ selection: { fields: { id: true } } })
useDeleteTransferUsageLogMutation({})
```

## Examples

### List all transferUsageLogs

```typescript
const { data, isLoading } = useTransferUsageLogsQuery({
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});
```

### Create a transferUsageLog

```typescript
const { mutate } = useCreateTransferUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' });
```
