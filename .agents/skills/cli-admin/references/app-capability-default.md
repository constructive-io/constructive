# appCapabilityDefault

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AppCapabilityDefault records via csdk CLI

## Usage

```bash
csdk app-capability-default list
csdk app-capability-default list --where.<field>.<op> <value> --orderBy <values>
csdk app-capability-default list --limit 10 --after <cursor>
csdk app-capability-default find-first --where.<field>.<op> <value>
csdk app-capability-default get --id <UUID>
csdk app-capability-default create [--capabilities <BitString>]
csdk app-capability-default update --id <UUID> [--capabilities <BitString>]
csdk app-capability-default delete --id <UUID>
```

## Examples

### List appCapabilityDefault records

```bash
csdk app-capability-default list
```

### List appCapabilityDefault records with pagination

```bash
csdk app-capability-default list --limit 10 --offset 0
```

### List appCapabilityDefault records with cursor pagination

```bash
csdk app-capability-default list --limit 10 --after <cursor>
```

### Find first matching appCapabilityDefault

```bash
csdk app-capability-default find-first --where.id.equalTo <value>
```

### List appCapabilityDefault records with field selection

```bash
csdk app-capability-default list --select id,id
```

### List appCapabilityDefault records with filtering and ordering

```bash
csdk app-capability-default list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a appCapabilityDefault

```bash
csdk app-capability-default create [--capabilities <BitString>]
```

### Get a appCapabilityDefault by id

```bash
csdk app-capability-default get --id <value>
```
