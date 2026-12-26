# orgBucket

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgBucket records via csdk CLI

## Usage

```bash
csdk org-bucket list
csdk org-bucket list --where.<field>.<op> <value> --orderBy <values>
csdk org-bucket list --limit 10 --after <cursor>
csdk org-bucket find-first --where.<field>.<op> <value>
csdk org-bucket get --id <UUID>
csdk org-bucket create --actorId <UUID> --key <String> --ownerId <UUID> [--allowCustomKeys <Boolean>] [--allowedMimeTypes <String>] [--allowedOrigins <String>] [--description <String>] [--destinationBucketId <UUID>] [--isPublic <Boolean>] [--maxFileSize <BigInt>] [--physicalName <String>] [--provisionRequestedAt <Datetime>] [--stagingTtl <Interval>] [--tags <String>] [--type <BucketType>]
csdk org-bucket update --id <UUID> [--actorId <UUID>] [--allowCustomKeys <Boolean>] [--allowedMimeTypes <String>] [--allowedOrigins <String>] [--description <String>] [--destinationBucketId <UUID>] [--isPublic <Boolean>] [--key <String>] [--maxFileSize <BigInt>] [--ownerId <UUID>] [--physicalName <String>] [--provisionRequestedAt <Datetime>] [--stagingTtl <Interval>] [--tags <String>] [--type <BucketType>]
csdk org-bucket delete --id <UUID>
```

## Examples

### List orgBucket records

```bash
csdk org-bucket list
```

### List orgBucket records with pagination

```bash
csdk org-bucket list --limit 10 --offset 0
```

### List orgBucket records with cursor pagination

```bash
csdk org-bucket list --limit 10 --after <cursor>
```

### Find first matching orgBucket

```bash
csdk org-bucket find-first --where.id.equalTo <value>
```

### List orgBucket records with field selection

```bash
csdk org-bucket list --select id,id
```

### List orgBucket records with filtering and ordering

```bash
csdk org-bucket list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgBucket

```bash
csdk org-bucket create --actorId <UUID> --key <String> --ownerId <UUID> [--allowCustomKeys <Boolean>] [--allowedMimeTypes <String>] [--allowedOrigins <String>] [--description <String>] [--destinationBucketId <UUID>] [--isPublic <Boolean>] [--maxFileSize <BigInt>] [--physicalName <String>] [--provisionRequestedAt <Datetime>] [--stagingTtl <Interval>] [--tags <String>] [--type <BucketType>]
```

### Get a orgBucket by id

```bash
csdk org-bucket get --id <value>
```
