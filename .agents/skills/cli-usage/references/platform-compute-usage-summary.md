# platformComputeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformComputeUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-compute-usage-summary list
csdk platform-compute-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-compute-usage-summary list --limit 10 --after <cursor>
csdk platform-compute-usage-summary find-first --where.<field>.<op> <value>
csdk platform-compute-usage-summary get --id <UUID>
csdk platform-compute-usage-summary create --databaseId <UUID> --date <Date> --taskIdentifier <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
csdk platform-compute-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--taskIdentifier <String>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
csdk platform-compute-usage-summary delete --id <UUID>
```

## Examples

### List platformComputeUsageSummary records

```bash
csdk platform-compute-usage-summary list
```

### List platformComputeUsageSummary records with pagination

```bash
csdk platform-compute-usage-summary list --limit 10 --offset 0
```

### List platformComputeUsageSummary records with cursor pagination

```bash
csdk platform-compute-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformComputeUsageSummary

```bash
csdk platform-compute-usage-summary find-first --where.id.equalTo <value>
```

### List platformComputeUsageSummary records with field selection

```bash
csdk platform-compute-usage-summary list --select id,id
```

### List platformComputeUsageSummary records with filtering and ordering

```bash
csdk platform-compute-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformComputeUsageSummary

```bash
csdk platform-compute-usage-summary create --databaseId <UUID> --date <Date> --taskIdentifier <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
```

### Get a platformComputeUsageSummary by id

```bash
csdk platform-compute-usage-summary get --id <value>
```
