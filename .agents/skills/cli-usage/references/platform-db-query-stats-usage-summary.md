# platformDbQueryStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformDbQueryStatsUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-db-query-stats-usage-summary list
csdk platform-db-query-stats-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-db-query-stats-usage-summary list --limit 10 --after <cursor>
csdk platform-db-query-stats-usage-summary find-first --where.<field>.<op> <value>
csdk platform-db-query-stats-usage-summary get --id <UUID>
csdk platform-db-query-stats-usage-summary create --databaseId <UUID> --date <Date> [--avgReadTimeMs <BigFloat>] [--avgWriteTimeMs <BigFloat>] [--maxReadTimeMs <BigFloat>] [--maxWriteTimeMs <BigFloat>] [--sampleCount <Int>]
csdk platform-db-query-stats-usage-summary update --id <UUID> [--avgReadTimeMs <BigFloat>] [--avgWriteTimeMs <BigFloat>] [--databaseId <UUID>] [--date <Date>] [--maxReadTimeMs <BigFloat>] [--maxWriteTimeMs <BigFloat>] [--sampleCount <Int>]
csdk platform-db-query-stats-usage-summary delete --id <UUID>
```

## Examples

### List platformDbQueryStatsUsageSummary records

```bash
csdk platform-db-query-stats-usage-summary list
```

### List platformDbQueryStatsUsageSummary records with pagination

```bash
csdk platform-db-query-stats-usage-summary list --limit 10 --offset 0
```

### List platformDbQueryStatsUsageSummary records with cursor pagination

```bash
csdk platform-db-query-stats-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformDbQueryStatsUsageSummary

```bash
csdk platform-db-query-stats-usage-summary find-first --where.id.equalTo <value>
```

### List platformDbQueryStatsUsageSummary records with field selection

```bash
csdk platform-db-query-stats-usage-summary list --select id,id
```

### List platformDbQueryStatsUsageSummary records with filtering and ordering

```bash
csdk platform-db-query-stats-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformDbQueryStatsUsageSummary

```bash
csdk platform-db-query-stats-usage-summary create --databaseId <UUID> --date <Date> [--avgReadTimeMs <BigFloat>] [--avgWriteTimeMs <BigFloat>] [--maxReadTimeMs <BigFloat>] [--maxWriteTimeMs <BigFloat>] [--sampleCount <Int>]
```

### Get a platformDbQueryStatsUsageSummary by id

```bash
csdk platform-db-query-stats-usage-summary get --id <value>
```
