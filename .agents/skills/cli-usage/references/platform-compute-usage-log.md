# platformComputeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformComputeUsageLog records via csdk CLI

## Usage

```bash
csdk platform-compute-usage-log list
csdk platform-compute-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-compute-usage-log list --limit 10 --after <cursor>
csdk platform-compute-usage-log find-first --where.<field>.<op> <value>
csdk platform-compute-usage-log get --id <UUID>
csdk platform-compute-usage-log create --durationMs <Int> --status <String> --taskIdentifier <String> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>]
csdk platform-compute-usage-log update --id <UUID> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--durationMs <Int>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>] [--status <String>] [--taskIdentifier <String>]
csdk platform-compute-usage-log delete --id <UUID>
```

## Examples

### List platformComputeUsageLog records

```bash
csdk platform-compute-usage-log list
```

### List platformComputeUsageLog records with pagination

```bash
csdk platform-compute-usage-log list --limit 10 --offset 0
```

### List platformComputeUsageLog records with cursor pagination

```bash
csdk platform-compute-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformComputeUsageLog

```bash
csdk platform-compute-usage-log find-first --where.id.equalTo <value>
```

### List platformComputeUsageLog records with field selection

```bash
csdk platform-compute-usage-log list --select id,id
```

### List platformComputeUsageLog records with filtering and ordering

```bash
csdk platform-compute-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformComputeUsageLog

```bash
csdk platform-compute-usage-log create --durationMs <Int> --status <String> --taskIdentifier <String> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>]
```

### Get a platformComputeUsageLog by id

```bash
csdk platform-compute-usage-log get --id <value>
```
