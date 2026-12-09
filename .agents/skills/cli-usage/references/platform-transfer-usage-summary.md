# platformTransferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformTransferUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-transfer-usage-summary list
csdk platform-transfer-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-transfer-usage-summary list --limit 10 --after <cursor>
csdk platform-transfer-usage-summary find-first --where.<field>.<op> <value>
csdk platform-transfer-usage-summary get --id <UUID>
csdk platform-transfer-usage-summary create --databaseId <UUID> --date <Date> --direction <String> --transferType <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>]
csdk platform-transfer-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--direction <String>] [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>] [--transferType <String>]
csdk platform-transfer-usage-summary delete --id <UUID>
```

## Examples

### List platformTransferUsageSummary records

```bash
csdk platform-transfer-usage-summary list
```

### List platformTransferUsageSummary records with pagination

```bash
csdk platform-transfer-usage-summary list --limit 10 --offset 0
```

### List platformTransferUsageSummary records with cursor pagination

```bash
csdk platform-transfer-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformTransferUsageSummary

```bash
csdk platform-transfer-usage-summary find-first --where.id.equalTo <value>
```

### List platformTransferUsageSummary records with field selection

```bash
csdk platform-transfer-usage-summary list --select id,id
```

### List platformTransferUsageSummary records with filtering and ordering

```bash
csdk platform-transfer-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformTransferUsageSummary

```bash
csdk platform-transfer-usage-summary create --databaseId <UUID> --date <Date> --direction <String> --transferType <String> [--entityId <UUID>] [--entityType <String>] [--failed <BigInt>] [--maxLatencyMs <Int>] [--minLatencyMs <Int>] [--organizationId <UUID>] [--successful <BigInt>] [--totalBytes <BigInt>] [--totalLatencyMs <BigInt>] [--totalRequests <BigInt>]
```

### Get a platformTransferUsageSummary by id

```bash
csdk platform-transfer-usage-summary get --id <value>
```
