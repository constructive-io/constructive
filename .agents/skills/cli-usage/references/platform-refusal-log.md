# platformRefusalLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformRefusalLog records via csdk CLI

## Usage

```bash
csdk platform-refusal-log list
csdk platform-refusal-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-refusal-log list --limit 10 --after <cursor>
csdk platform-refusal-log find-first --where.<field>.<op> <value>
csdk platform-refusal-log get --id <UUID>
csdk platform-refusal-log create --count <BigInt> --firstSeenAt <Datetime> --lane <String> --lastSeenAt <Datetime> --reason <String> --routeKey <String> --sourceBucket <String> [--databaseId <UUID>] [--minuteBucket <Datetime>]
csdk platform-refusal-log update --id <UUID> [--count <BigInt>] [--databaseId <UUID>] [--firstSeenAt <Datetime>] [--lane <String>] [--lastSeenAt <Datetime>] [--minuteBucket <Datetime>] [--reason <String>] [--routeKey <String>] [--sourceBucket <String>]
csdk platform-refusal-log delete --id <UUID>
```

## Examples

### List platformRefusalLog records

```bash
csdk platform-refusal-log list
```

### List platformRefusalLog records with pagination

```bash
csdk platform-refusal-log list --limit 10 --offset 0
```

### List platformRefusalLog records with cursor pagination

```bash
csdk platform-refusal-log list --limit 10 --after <cursor>
```

### Find first matching platformRefusalLog

```bash
csdk platform-refusal-log find-first --where.id.equalTo <value>
```

### List platformRefusalLog records with field selection

```bash
csdk platform-refusal-log list --select id,id
```

### List platformRefusalLog records with filtering and ordering

```bash
csdk platform-refusal-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformRefusalLog

```bash
csdk platform-refusal-log create --count <BigInt> --firstSeenAt <Datetime> --lane <String> --lastSeenAt <Datetime> --reason <String> --routeKey <String> --sourceBucket <String> [--databaseId <UUID>] [--minuteBucket <Datetime>]
```

### Get a platformRefusalLog by id

```bash
csdk platform-refusal-log get --id <value>
```
