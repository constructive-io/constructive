# computeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of job completions with duration and status

## Usage

```typescript
useComputeUsageLogsQuery({ selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } } })
useComputeUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } } })
useCreateComputeUsageLogMutation({ selection: { fields: { id: true } } })
useUpdateComputeUsageLogMutation({ selection: { fields: { id: true } } })
useDeleteComputeUsageLogMutation({})
```

## Examples

### List all computeUsageLogs

```typescript
const { data, isLoading } = useComputeUsageLogsQuery({
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});
```

### Create a computeUsageLog

```typescript
const { mutate } = useCreateComputeUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' });
```
