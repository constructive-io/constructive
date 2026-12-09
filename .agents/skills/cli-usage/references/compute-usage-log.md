# computeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for ComputeUsageLog records via csdk CLI

## Usage

```bash
csdk compute-usage-log list
csdk compute-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk compute-usage-log list --limit 10 --after <cursor>
csdk compute-usage-log find-first --where.<field>.<op> <value>
csdk compute-usage-log get --id <UUID>
csdk compute-usage-log create --durationMs <Int> --status <String> --taskIdentifier <String> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>]
csdk compute-usage-log update --id <UUID> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--durationMs <Int>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>] [--status <String>] [--taskIdentifier <String>]
csdk compute-usage-log delete --id <UUID>
```

## Examples

### List computeUsageLog records

```bash
csdk compute-usage-log list
```

### List computeUsageLog records with pagination

```bash
csdk compute-usage-log list --limit 10 --offset 0
```

### List computeUsageLog records with cursor pagination

```bash
csdk compute-usage-log list --limit 10 --after <cursor>
```

### Find first matching computeUsageLog

```bash
csdk compute-usage-log find-first --where.id.equalTo <value>
```

### List computeUsageLog records with field selection

```bash
csdk compute-usage-log list --select id,id
```

### List computeUsageLog records with filtering and ordering

```bash
csdk compute-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a computeUsageLog

```bash
csdk compute-usage-log create --durationMs <Int> --status <String> --taskIdentifier <String> [--actorId <UUID>] [--completedAt <Datetime>] [--databaseId <UUID>] [--entityId <UUID>] [--entityType <String>] [--error <String>] [--invocationId <UUID>] [--jobId <BigInt>] [--metadata <JSON>] [--namespaceId <UUID>] [--organizationId <UUID>] [--principalId <UUID>]
```

### Get a computeUsageLog by id

```bash
csdk compute-usage-log get --id <value>
```
