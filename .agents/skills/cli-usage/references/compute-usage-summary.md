# computeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for ComputeUsageSummary records via csdk CLI

## Usage

```bash
csdk compute-usage-summary list
csdk compute-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk compute-usage-summary list --limit 10 --after <cursor>
csdk compute-usage-summary find-first --where.<field>.<op> <value>
csdk compute-usage-summary get --id <UUID>
csdk compute-usage-summary create --databaseId <UUID> --date <Date> --taskIdentifier <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
csdk compute-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--taskIdentifier <String>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
csdk compute-usage-summary delete --id <UUID>
```

## Examples

### List computeUsageSummary records

```bash
csdk compute-usage-summary list
```

### List computeUsageSummary records with pagination

```bash
csdk compute-usage-summary list --limit 10 --offset 0
```

### List computeUsageSummary records with cursor pagination

```bash
csdk compute-usage-summary list --limit 10 --after <cursor>
```

### Find first matching computeUsageSummary

```bash
csdk compute-usage-summary find-first --where.id.equalTo <value>
```

### List computeUsageSummary records with field selection

```bash
csdk compute-usage-summary list --select id,id
```

### List computeUsageSummary records with filtering and ordering

```bash
csdk compute-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a computeUsageSummary

```bash
csdk compute-usage-summary create --databaseId <UUID> --date <Date> --taskIdentifier <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--invocationCalls <BigInt>] [--maxDurationMs <Int>] [--minDurationMs <Int>] [--namespaceId <UUID>] [--organizationId <UUID>] [--successful <BigInt>] [--totalCalls <BigInt>] [--totalDurationMs <BigInt>] [--totalStorageBytes <BigInt>]
```

### Get a computeUsageSummary by id

```bash
csdk compute-usage-summary get --id <value>
```
