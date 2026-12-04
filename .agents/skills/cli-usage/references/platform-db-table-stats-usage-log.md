# platformDbTableStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformDbTableStatsUsageLog records via csdk CLI

## Usage

```bash
csdk platform-db-table-stats-usage-log list
csdk platform-db-table-stats-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-db-table-stats-usage-log list --limit 10 --after <cursor>
csdk platform-db-table-stats-usage-log find-first --where.<field>.<op> <value>
csdk platform-db-table-stats-usage-log get --id <UUID>
csdk platform-db-table-stats-usage-log create --schemaName <String> --tableName <String> [--capturedAt <Datetime>] [--databaseId <UUID>] [--sizeBytes <BigInt>] [--totalDeletes <BigInt>] [--totalReads <BigInt>] [--totalUpdates <BigInt>] [--totalWrites <BigInt>]
csdk platform-db-table-stats-usage-log update --id <UUID> [--capturedAt <Datetime>] [--databaseId <UUID>] [--schemaName <String>] [--sizeBytes <BigInt>] [--tableName <String>] [--totalDeletes <BigInt>] [--totalReads <BigInt>] [--totalUpdates <BigInt>] [--totalWrites <BigInt>]
csdk platform-db-table-stats-usage-log delete --id <UUID>
```

## Examples

### List platformDbTableStatsUsageLog records

```bash
csdk platform-db-table-stats-usage-log list
```

### List platformDbTableStatsUsageLog records with pagination

```bash
csdk platform-db-table-stats-usage-log list --limit 10 --offset 0
```

### List platformDbTableStatsUsageLog records with cursor pagination

```bash
csdk platform-db-table-stats-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformDbTableStatsUsageLog

```bash
csdk platform-db-table-stats-usage-log find-first --where.id.equalTo <value>
```

### List platformDbTableStatsUsageLog records with field selection

```bash
csdk platform-db-table-stats-usage-log list --select id,id
```

### List platformDbTableStatsUsageLog records with filtering and ordering

```bash
csdk platform-db-table-stats-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformDbTableStatsUsageLog

```bash
csdk platform-db-table-stats-usage-log create --schemaName <String> --tableName <String> [--capturedAt <Datetime>] [--databaseId <UUID>] [--sizeBytes <BigInt>] [--totalDeletes <BigInt>] [--totalReads <BigInt>] [--totalUpdates <BigInt>] [--totalWrites <BigInt>]
```

### Get a platformDbTableStatsUsageLog by id

```bash
csdk platform-db-table-stats-usage-log get --id <value>
```
