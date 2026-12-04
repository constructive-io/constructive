# platformTransferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformTransferUsageLog records via csdk CLI

## Usage

```bash
csdk platform-transfer-usage-log list
csdk platform-transfer-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-transfer-usage-log list --limit 10 --after <cursor>
csdk platform-transfer-usage-log find-first --where.<field>.<op> <value>
csdk platform-transfer-usage-log get --id <UUID>
csdk platform-transfer-usage-log create --direction <String> --transferType <String> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>]
csdk platform-transfer-usage-log update --id <UUID> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--direction <String>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>] [--transferType <String>]
csdk platform-transfer-usage-log delete --id <UUID>
```

## Examples

### List platformTransferUsageLog records

```bash
csdk platform-transfer-usage-log list
```

### List platformTransferUsageLog records with pagination

```bash
csdk platform-transfer-usage-log list --limit 10 --offset 0
```

### List platformTransferUsageLog records with cursor pagination

```bash
csdk platform-transfer-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformTransferUsageLog

```bash
csdk platform-transfer-usage-log find-first --where.id.equalTo <value>
```

### List platformTransferUsageLog records with field selection

```bash
csdk platform-transfer-usage-log list --select id,id
```

### List platformTransferUsageLog records with filtering and ordering

```bash
csdk platform-transfer-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformTransferUsageLog

```bash
csdk platform-transfer-usage-log create --direction <String> --transferType <String> [--actorId <UUID>] [--bytesTransferred <BigInt>] [--databaseId <UUID>] [--endpoint <String>] [--entityId <UUID>] [--entityType <String>] [--latencyMs <Int>] [--metadata <JSON>] [--method <String>] [--organizationId <UUID>] [--principalId <UUID>] [--statusCode <Int>]
```

### Get a platformTransferUsageLog by id

```bash
csdk platform-transfer-usage-log get --id <value>
```
