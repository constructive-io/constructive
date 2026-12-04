# platformRefusalUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformRefusalUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-refusal-usage-summary list
csdk platform-refusal-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-refusal-usage-summary list --limit 10 --after <cursor>
csdk platform-refusal-usage-summary find-first --where.<field>.<op> <value>
csdk platform-refusal-usage-summary get --id <UUID>
csdk platform-refusal-usage-summary create --date <Date> --firstSeenAt <Datetime> --lane <String> --lastSeenAt <Datetime> --reason <String> --routeKey <String> [--count <BigInt>] [--databaseId <UUID>] [--distinctSources <Int>]
csdk platform-refusal-usage-summary update --id <UUID> [--count <BigInt>] [--databaseId <UUID>] [--date <Date>] [--distinctSources <Int>] [--firstSeenAt <Datetime>] [--lane <String>] [--lastSeenAt <Datetime>] [--reason <String>] [--routeKey <String>]
csdk platform-refusal-usage-summary delete --id <UUID>
```

## Examples

### List platformRefusalUsageSummary records

```bash
csdk platform-refusal-usage-summary list
```

### List platformRefusalUsageSummary records with pagination

```bash
csdk platform-refusal-usage-summary list --limit 10 --offset 0
```

### List platformRefusalUsageSummary records with cursor pagination

```bash
csdk platform-refusal-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformRefusalUsageSummary

```bash
csdk platform-refusal-usage-summary find-first --where.id.equalTo <value>
```

### List platformRefusalUsageSummary records with field selection

```bash
csdk platform-refusal-usage-summary list --select id,id
```

### List platformRefusalUsageSummary records with filtering and ordering

```bash
csdk platform-refusal-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformRefusalUsageSummary

```bash
csdk platform-refusal-usage-summary create --date <Date> --firstSeenAt <Datetime> --lane <String> --lastSeenAt <Datetime> --reason <String> --routeKey <String> [--count <BigInt>] [--databaseId <UUID>] [--distinctSources <Int>]
```

### Get a platformRefusalUsageSummary by id

```bash
csdk platform-refusal-usage-summary get --id <value>
```
