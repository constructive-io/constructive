# storageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for StorageUsageSummary records via csdk CLI

## Usage

```bash
csdk storage-usage-summary list
csdk storage-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk storage-usage-summary list --limit 10 --after <cursor>
csdk storage-usage-summary find-first --where.<field>.<op> <value>
csdk storage-usage-summary get --id <UUID>
csdk storage-usage-summary create --bucketKey <String> --databaseId <UUID> --date <Date> [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
csdk storage-usage-summary update --id <UUID> [--bucketKey <String>] [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--databaseId <UUID>] [--date <Date>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
csdk storage-usage-summary delete --id <UUID>
```

## Examples

### List storageUsageSummary records

```bash
csdk storage-usage-summary list
```

### List storageUsageSummary records with pagination

```bash
csdk storage-usage-summary list --limit 10 --offset 0
```

### List storageUsageSummary records with cursor pagination

```bash
csdk storage-usage-summary list --limit 10 --after <cursor>
```

### Find first matching storageUsageSummary

```bash
csdk storage-usage-summary find-first --where.id.equalTo <value>
```

### List storageUsageSummary records with field selection

```bash
csdk storage-usage-summary list --select id,id
```

### List storageUsageSummary records with filtering and ordering

```bash
csdk storage-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a storageUsageSummary

```bash
csdk storage-usage-summary create --bucketKey <String> --databaseId <UUID> --date <Date> [--bytesDownloaded <BigInt>] [--bytesUploaded <BigInt>] [--deletes <BigInt>] [--downloads <BigInt>] [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--peakBytes <BigInt>] [--peakFileCount <Int>] [--uploads <BigInt>]
```

### Get a storageUsageSummary by id

```bash
csdk storage-usage-summary get --id <value>
```
