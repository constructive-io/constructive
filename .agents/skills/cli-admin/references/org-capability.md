# orgCapability

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgCapability records via csdk CLI

## Usage

```bash
csdk org-capability list
csdk org-capability list --where.<field>.<op> <value> --orderBy <values>
csdk org-capability list --limit 10 --after <cursor>
csdk org-capability find-first --where.<field>.<op> <value>
csdk org-capability get --id <UUID>
csdk org-capability create [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
csdk org-capability update --id <UUID> [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
csdk org-capability delete --id <UUID>
```

## Examples

### List orgCapability records

```bash
csdk org-capability list
```

### List orgCapability records with pagination

```bash
csdk org-capability list --limit 10 --offset 0
```

### List orgCapability records with cursor pagination

```bash
csdk org-capability list --limit 10 --after <cursor>
```

### Find first matching orgCapability

```bash
csdk org-capability find-first --where.id.equalTo <value>
```

### List orgCapability records with field selection

```bash
csdk org-capability list --select id,id
```

### List orgCapability records with filtering and ordering

```bash
csdk org-capability list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgCapability

```bash
csdk org-capability create [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
```

### Get a orgCapability by id

```bash
csdk org-capability get --id <value>
```
