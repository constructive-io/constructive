# platformStorageUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformStorageUsageLog records via csdk CLI

## Usage

```bash
csdk platform-storage-usage-log list
csdk platform-storage-usage-log list --where.<field>.<op> <value> --orderBy <values>
csdk platform-storage-usage-log list --limit 10 --after <cursor>
csdk platform-storage-usage-log find-first --where.<field>.<op> <value>
csdk platform-storage-usage-log get --id <UUID>
csdk platform-storage-usage-log create --bucketKey <String> --operation <String> [--actorId <UUID>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
csdk platform-storage-usage-log update --id <UUID> [--actorId <UUID>] [--bucketKey <String>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--operation <String>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
csdk platform-storage-usage-log delete --id <UUID>
```

## Examples

### List platformStorageUsageLog records

```bash
csdk platform-storage-usage-log list
```

### List platformStorageUsageLog records with pagination

```bash
csdk platform-storage-usage-log list --limit 10 --offset 0
```

### List platformStorageUsageLog records with cursor pagination

```bash
csdk platform-storage-usage-log list --limit 10 --after <cursor>
```

### Find first matching platformStorageUsageLog

```bash
csdk platform-storage-usage-log find-first --where.id.equalTo <value>
```

### List platformStorageUsageLog records with field selection

```bash
csdk platform-storage-usage-log list --select id,id
```

### List platformStorageUsageLog records with filtering and ordering

```bash
csdk platform-storage-usage-log list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformStorageUsageLog

```bash
csdk platform-storage-usage-log create --bucketKey <String> --operation <String> [--actorId <UUID>] [--contentType <String>] [--databaseId <UUID>] [--deltaBytes <BigInt>] [--entityId <UUID>] [--entityType <String>] [--fileCount <Int>] [--fileSizeBytes <BigInt>] [--metadata <JSON>] [--organizationId <UUID>] [--principalId <UUID>] [--snapshotAt <Datetime>] [--totalBytes <BigInt>]
```

### Get a platformStorageUsageLog by id

```bash
csdk platform-storage-usage-log get --id <value>
```
