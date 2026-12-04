# platformDbTableStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformDbTableStatsUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-db-table-stats-usage-summary list
csdk platform-db-table-stats-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-db-table-stats-usage-summary list --limit 10 --after <cursor>
csdk platform-db-table-stats-usage-summary find-first --where.<field>.<op> <value>
csdk platform-db-table-stats-usage-summary get --id <UUID>
csdk platform-db-table-stats-usage-summary create --databaseId <UUID> --date <Date> --schemaName <String> --tableName <String> [--maxReads <BigInt>] [--maxSizeBytes <BigInt>] [--maxWrites <BigInt>] [--sampleCount <Int>]
csdk platform-db-table-stats-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--maxReads <BigInt>] [--maxSizeBytes <BigInt>] [--maxWrites <BigInt>] [--sampleCount <Int>] [--schemaName <String>] [--tableName <String>]
csdk platform-db-table-stats-usage-summary delete --id <UUID>
```

## Examples

### List platformDbTableStatsUsageSummary records

```bash
csdk platform-db-table-stats-usage-summary list
```

### List platformDbTableStatsUsageSummary records with pagination

```bash
csdk platform-db-table-stats-usage-summary list --limit 10 --offset 0
```

### List platformDbTableStatsUsageSummary records with cursor pagination

```bash
csdk platform-db-table-stats-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformDbTableStatsUsageSummary

```bash
csdk platform-db-table-stats-usage-summary find-first --where.id.equalTo <value>
```

### List platformDbTableStatsUsageSummary records with field selection

```bash
csdk platform-db-table-stats-usage-summary list --select id,id
```

### List platformDbTableStatsUsageSummary records with filtering and ordering

```bash
csdk platform-db-table-stats-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformDbTableStatsUsageSummary

```bash
csdk platform-db-table-stats-usage-summary create --databaseId <UUID> --date <Date> --schemaName <String> --tableName <String> [--maxReads <BigInt>] [--maxSizeBytes <BigInt>] [--maxWrites <BigInt>] [--sampleCount <Int>]
```

### Get a platformDbTableStatsUsageSummary by id

```bash
csdk platform-db-table-stats-usage-summary get --id <value>
```
