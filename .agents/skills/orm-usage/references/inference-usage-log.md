# inferenceUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context

## Usage

```typescript
db.inferenceUsageLog.findMany({ select: { id: true } }).execute()
db.inferenceUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.inferenceUsageLog.create({ data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' }, select: { id: true } }).execute()
db.inferenceUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.inferenceUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all inferenceUsageLog records

```typescript
const items = await db.inferenceUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a inferenceUsageLog

```typescript
const item = await db.inferenceUsageLog.create({
  data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' },
  select: { id: true }
}).execute();
```
