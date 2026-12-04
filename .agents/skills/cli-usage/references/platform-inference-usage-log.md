# platformInferenceUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformInferenceUsageLog records via csdk CLI

## Usage

```bash
csdk platform-inference-usage-log list
csdk platform-inference-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-inference-usage-log list --limit 10 --after <cursor>
csdk platform-inference-usage-log find-first --where.<field>.<op> <value>
csdk platform-inference-usage-log get --id <UUID>
csdk platform-inference-usage-log create --model <String> --operation <String> --service <String> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--status <String>] [--totalTokens <BigInt>]
csdk platform-inference-usage-log update --id <UUID> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--model <String>] [--operation <String>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--service <String>] [--status <String>] [--totalTokens <BigInt>]
csdk platform-inference-usage-log delete --id <UUID>
```

## Examples

### List platformInferenceUsageLog records

```bash
csdk platform-inference-usage-log list
```

### List platformInferenceUsageLog records with pagination

```bash
csdk platform-inference-usage-log list --limit 10 --offset 0
```

### List platformInferenceUsageLog records with cursor pagination

```bash
csdk platform-inference-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformInferenceUsageLog

```bash
csdk platform-inference-usage-log find-first --where.id.equalTo <value>
```

### List platformInferenceUsageLog records with field selection

```bash
csdk platform-inference-usage-log list --select id,id
```

### List platformInferenceUsageLog records with filtering and ordering

```bash
csdk platform-inference-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformInferenceUsageLog

```bash
csdk platform-inference-usage-log create --model <String> --operation <String> --service <String> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--status <String>] [--totalTokens <BigInt>]
```

### Get a platformInferenceUsageLog by id

```bash
csdk platform-inference-usage-log get --id <value>
```
