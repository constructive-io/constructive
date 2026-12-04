# inferenceUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for InferenceUsageLog records via csdk CLI

## Usage

```bash
csdk inference-usage-log list
csdk inference-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk inference-usage-log list --limit 10 --after <cursor>
csdk inference-usage-log find-first --where.<field>.<op> <value>
csdk inference-usage-log get --id <UUID>
csdk inference-usage-log create --model <String> --operation <String> --service <String> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--status <String>] [--totalTokens <BigInt>]
csdk inference-usage-log update --id <UUID> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--model <String>] [--operation <String>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--service <String>] [--status <String>] [--totalTokens <BigInt>]
csdk inference-usage-log delete --id <UUID>
```

## Examples

### List inferenceUsageLog records

```bash
csdk inference-usage-log list
```

### List inferenceUsageLog records with pagination

```bash
csdk inference-usage-log list --limit 10 --offset 0
```

### List inferenceUsageLog records with cursor pagination

```bash
csdk inference-usage-log list --limit 10 --after <cursor>
```

### Find first matching inferenceUsageLog

```bash
csdk inference-usage-log find-first --where.id.equalTo <value>
```

### List inferenceUsageLog records with field selection

```bash
csdk inference-usage-log list --select id,id
```

### List inferenceUsageLog records with filtering and ordering

```bash
csdk inference-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a inferenceUsageLog

```bash
csdk inference-usage-log create --model <String> --operation <String> --service <String> [--actorId <UUID>] [--attempt <Int>] [--cacheReadTokens <BigInt>] [--cacheWriteTokens <BigInt>] [--chunksRetrieved <Int>] [--cost <BigFloat>] [--databaseId <UUID>] [--embeddingLatencyMs <Int>] [--embeddingModel <String>] [--entityId <UUID>] [--entityType <String>] [--errorType <String>] [--inputTokens <BigInt>] [--invocationId <UUID>] [--jobId <BigInt>] [--latencyMs <Int>] [--metadata <JSON>] [--organizationId <UUID>] [--outputTokens <BigInt>] [--priceId <UUID>] [--principalId <UUID>] [--provider <String>] [--ragEnabled <Boolean>] [--rawUsage <JSON>] [--requestId <UUID>] [--runId <UUID>] [--status <String>] [--totalTokens <BigInt>]
```

### Get a inferenceUsageLog by id

```bash
csdk inference-usage-log get --id <value>
```
