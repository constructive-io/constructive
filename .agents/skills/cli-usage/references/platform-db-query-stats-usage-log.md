# platformDbQueryStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformDbQueryStatsUsageLog records via csdk CLI

## Usage

```bash
csdk platform-db-query-stats-usage-log list
csdk platform-db-query-stats-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-db-query-stats-usage-log list --limit 10 --after <cursor>
csdk platform-db-query-stats-usage-log find-first --where.<field>.<op> <value>
csdk platform-db-query-stats-usage-log get --id <UUID>
csdk platform-db-query-stats-usage-log create [--capturedAt <Datetime>] [--databaseId <UUID>] [--readTimeMs <BigFloat>] [--writeTimeMs <BigFloat>]
csdk platform-db-query-stats-usage-log update --id <UUID> [--capturedAt <Datetime>] [--databaseId <UUID>] [--readTimeMs <BigFloat>] [--writeTimeMs <BigFloat>]
csdk platform-db-query-stats-usage-log delete --id <UUID>
```

## Examples

### List platformDbQueryStatsUsageLog records

```bash
csdk platform-db-query-stats-usage-log list
```

### List platformDbQueryStatsUsageLog records with pagination

```bash
csdk platform-db-query-stats-usage-log list --limit 10 --offset 0
```

### List platformDbQueryStatsUsageLog records with cursor pagination

```bash
csdk platform-db-query-stats-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformDbQueryStatsUsageLog

```bash
csdk platform-db-query-stats-usage-log find-first --where.id.equalTo <value>
```

### List platformDbQueryStatsUsageLog records with field selection

```bash
csdk platform-db-query-stats-usage-log list --select id,id
```

### List platformDbQueryStatsUsageLog records with filtering and ordering

```bash
csdk platform-db-query-stats-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformDbQueryStatsUsageLog

```bash
csdk platform-db-query-stats-usage-log create [--capturedAt <Datetime>] [--databaseId <UUID>] [--readTimeMs <BigFloat>] [--writeTimeMs <BigFloat>]
```

### Get a platformDbQueryStatsUsageLog by id

```bash
csdk platform-db-query-stats-usage-log get --id <value>
```
