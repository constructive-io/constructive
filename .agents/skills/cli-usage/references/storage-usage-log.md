# storageUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for StorageUsageLog records via csdk CLI

## Usage

```bash
csdk storage-usage-log list
csdk storage-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk storage-usage-log list --limit 10 --after <cursor>
csdk storage-usage-log find-first --where.<field>.<op> <value>
csdk storage-usage-log get --id <UUID>
csdk storage-usage-log create --bucketKey <String> --operation <String> [--actorId <UUID>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
csdk storage-usage-log update --id <UUID> [--actorId <UUID>] [--bucketKey <String>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--operation <String>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
csdk storage-usage-log delete --id <UUID>
```

## Examples

### List storageUsageLog records

```bash
csdk storage-usage-log list
```

### List storageUsageLog records with pagination

```bash
csdk storage-usage-log list --limit 10 --offset 0
```

### List storageUsageLog records with cursor pagination

```bash
csdk storage-usage-log list --limit 10 --after <cursor>
```

### Find first matching storageUsageLog

```bash
csdk storage-usage-log find-first --where.id.equalTo <value>
```

### List storageUsageLog records with field selection

```bash
csdk storage-usage-log list --select id,id
```

### List storageUsageLog records with filtering and ordering

```bash
csdk storage-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a storageUsageLog

```bash
csdk storage-usage-log create --bucketKey <String> --operation <String> [--actorId <UUID>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
```

### Get a storageUsageLog by id

```bash
csdk storage-usage-log get --id <value>
```
