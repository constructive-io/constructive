# platformTransferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking

## Usage

```typescript
usePlatformTransferUsageLogsQuery({ selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } } })
usePlatformTransferUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } } })
useCreatePlatformTransferUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformTransferUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformTransferUsageLogMutation({})
```

## Examples

### List all platformTransferUsageLogs

```typescript
const { data, isLoading } = usePlatformTransferUsageLogsQuery({
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});
```

### Create a platformTransferUsageLog

```typescript
const { mutate } = useCreatePlatformTransferUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' });
```
