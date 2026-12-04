# platformComputeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of job completions with duration and status

## Usage

```typescript
usePlatformComputeUsageLogsQuery({ selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } } })
usePlatformComputeUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } } })
useCreatePlatformComputeUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformComputeUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformComputeUsageLogMutation({})
```

## Examples

### List all platformComputeUsageLogs

```typescript
const { data, isLoading } = usePlatformComputeUsageLogsQuery({
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});
```

### Create a platformComputeUsageLog

```typescript
const { mutate } = useCreatePlatformComputeUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' });
```
