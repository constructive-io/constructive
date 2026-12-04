# transferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for TransferUsageSummary records via csdk CLI

## Usage

```bash
csdk transfer-usage-summary list
csdk transfer-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk transfer-usage-summary list --limit 10 --after <cursor>
csdk transfer-usage-summary find-first --where.<field>.<op> <value>
csdk transfer-usage-summary get --id <UUID>
csdk transfer-usage-summary create --databaseId <UUID> --date <Date> --direction <String> --transferType <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>]
csdk transfer-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--direction <String>] [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>] [--transferType <String>]
csdk transfer-usage-summary delete --id <UUID>
```

## Examples

### List transferUsageSummary records

```bash
csdk transfer-usage-summary list
```

### List transferUsageSummary records with pagination

```bash
csdk transfer-usage-summary list --limit 10 --offset 0
```

### List transferUsageSummary records with cursor pagination

```bash
csdk transfer-usage-summary list --limit 10 --after <cursor>
```

### Find first matching transferUsageSummary

```bash
csdk transfer-usage-summary find-first --where.id.equalTo <value>
```

### List transferUsageSummary records with field selection

```bash
csdk transfer-usage-summary list --select id,id
```

### List transferUsageSummary records with filtering and ordering

```bash
csdk transfer-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a transferUsageSummary

```bash
csdk transfer-usage-summary create --databaseId <UUID> --date <Date> --direction <String> --transferType <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>]
```

### Get a transferUsageSummary by id

```bash
csdk transfer-usage-summary get --id <value>
```
