# appCapability

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AppCapability records via csdk CLI

## Usage

```bash
csdk app-capability list
csdk app-capability list --where.<field>.<op> <value> --orderBy <values>
csdk app-capability list --limit 10 --after <cursor>
csdk app-capability find-first --where.<field>.<op> <value>
csdk app-capability get --id <UUID>
csdk app-capability create [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
csdk app-capability update --id <UUID> [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
csdk app-capability delete --id <UUID>
```

## Examples

### List appCapability records

```bash
csdk app-capability list
```

### List appCapability records with pagination

```bash
csdk app-capability list --limit 10 --offset 0
```

### List appCapability records with cursor pagination

```bash
csdk app-capability list --limit 10 --after <cursor>
```

### Find first matching appCapability

```bash
csdk app-capability find-first --where.id.equalTo <value>
```

### List appCapability records with field selection

```bash
csdk app-capability list --select id,id
```

### List appCapability records with filtering and ordering

```bash
csdk app-capability list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a appCapability

```bash
csdk app-capability create [--bitnum <Int>] [--bitstr <BitString>] [--description <String>] [--kind <String>] [--name <String>]
```

### Get a appCapability by id

```bash
csdk app-capability get --id <value>
```
