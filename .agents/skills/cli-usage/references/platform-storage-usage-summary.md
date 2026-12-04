# platformStorageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformStorageUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-storage-usage-summary list
csdk platform-storage-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-storage-usage-summary list --limit 10 --after <cursor>
csdk platform-storage-usage-summary find-first --where.<field>.<op> <value>
csdk platform-storage-usage-summary get --id <UUID>
csdk platform-storage-usage-summary create --bucketKey <String> --databaseId <UUID> --date <Date> [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
csdk platform-storage-usage-summary update --id <UUID> [--bucketKey <String>] [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--databaseId <UUID>] [--date <Date>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
csdk platform-storage-usage-summary delete --id <UUID>
```

## Examples

### List platformStorageUsageSummary records

```bash
csdk platform-storage-usage-summary list
```

### List platformStorageUsageSummary records with pagination

```bash
csdk platform-storage-usage-summary list --limit 10 --offset 0
```

### List platformStorageUsageSummary records with cursor pagination

```bash
csdk platform-storage-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformStorageUsageSummary

```bash
csdk platform-storage-usage-summary find-first --where.id.equalTo <value>
```

### List platformStorageUsageSummary records with field selection

```bash
csdk platform-storage-usage-summary list --select id,id
```

### List platformStorageUsageSummary records with filtering and ordering

```bash
csdk platform-storage-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformStorageUsageSummary

```bash
csdk platform-storage-usage-summary create --bucketKey <String> --databaseId <UUID> --date <Date> [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
```

### Get a platformStorageUsageSummary by id

```bash
csdk platform-storage-usage-summary get --id <value>
```
