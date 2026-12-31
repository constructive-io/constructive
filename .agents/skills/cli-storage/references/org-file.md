# orgFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgFile records via csdk CLI

## Usage

```bash
csdk org-file list
csdk org-file list --where.<field>.<op> <value> --orderBy <values>
csdk org-file list --limit 10 --after <cursor>
csdk org-file find-first --where.<field>.<op> <value>
csdk org-file get --id <UUID>
csdk org-file update --id <UUID> [--actorId <UUID>] [--bucketId <UUID>] [--contentHash <String>] [--description <String>] [--expiryEnqueuedAt <Datetime>] [--filename <String>] [--isPublic <Boolean>] [--key <String>] [--logicalKey <String>] [--mimeType <String>] [--ownerId <UUID>] [--previousVersionId <UUID>] [--promotedAt <Datetime>] [--rejectionReason <String>] [--size <BigInt>] [--status <FileStatus>] [--tags <String>] [--upload <Upload>]
csdk org-file delete --id <UUID>
```

## Examples

### List orgFile records

```bash
csdk org-file list
```

### List orgFile records with pagination

```bash
csdk org-file list --limit 10 --offset 0
```

### List orgFile records with cursor pagination

```bash
csdk org-file list --limit 10 --after <cursor>
```

### Find first matching orgFile

```bash
csdk org-file find-first --where.id.equalTo <value>
```

### List orgFile records with field selection

```bash
csdk org-file list --select id,id
```

### List orgFile records with filtering and ordering

```bash
csdk org-file list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a orgFile by id

```bash
csdk org-file get --id <value>
```
