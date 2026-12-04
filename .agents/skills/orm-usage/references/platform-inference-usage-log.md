# platformInferenceUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context

## Usage

```typescript
db.platformInferenceUsageLog.findMany({ select: { id: true } }).execute()
db.platformInferenceUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformInferenceUsageLog.create({ data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' }, select: { id: true } }).execute()
db.platformInferenceUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformInferenceUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformInferenceUsageLog records

```typescript
const items = await db.platformInferenceUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a platformInferenceUsageLog

```typescript
const item = await db.platformInferenceUsageLog.create({
  data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' },
  select: { id: true }
}).execute();
```
