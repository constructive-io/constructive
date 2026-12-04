# platformInferenceUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context

## Usage

```typescript
usePlatformInferenceUsageLogsQuery({ selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } } })
usePlatformInferenceUsageLogQuery({ id: '<UUID>', selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } } })
useCreatePlatformInferenceUsageLogMutation({ selection: { fields: { id: true } } })
useUpdatePlatformInferenceUsageLogMutation({ selection: { fields: { id: true } } })
useDeletePlatformInferenceUsageLogMutation({})
```

## Examples

### List all platformInferenceUsageLogs

```typescript
const { data, isLoading } = usePlatformInferenceUsageLogsQuery({
  selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } },
});
```

### Create a platformInferenceUsageLog

```typescript
const { mutate } = useCreatePlatformInferenceUsageLogMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' });
```
