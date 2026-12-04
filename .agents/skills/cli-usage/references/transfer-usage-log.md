# transferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for TransferUsageLog records via csdk CLI

## Usage

```bash
csdk transfer-usage-log list
csdk transfer-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk transfer-usage-log list --limit 10 --after <cursor>
csdk transfer-usage-log find-first --where.<field>.<op> <value>
csdk transfer-usage-log get --id <UUID>
csdk transfer-usage-log create --direction <String> --transferType <String> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>]
csdk transfer-usage-log update --id <UUID> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--direction <String>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>] [--transferType <String>]
csdk transfer-usage-log delete --id <UUID>
```

## Examples

### List transferUsageLog records

```bash
csdk transfer-usage-log list
```

### List transferUsageLog records with pagination

```bash
csdk transfer-usage-log list --limit 10 --offset 0
```

### List transferUsageLog records with cursor pagination

```bash
csdk transfer-usage-log list --limit 10 --after <cursor>
```

### Find first matching transferUsageLog

```bash
csdk transfer-usage-log find-first --where.id.equalTo <value>
```

### List transferUsageLog records with field selection

```bash
csdk transfer-usage-log list --select id,id
```

### List transferUsageLog records with filtering and ordering

```bash
csdk transfer-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a transferUsageLog

```bash
csdk transfer-usage-log create --direction <String> --transferType <String> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>]
```

### Get a transferUsageLog by id

```bash
csdk transfer-usage-log get --id <value>
```
