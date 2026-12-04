# planCap

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlanCap records via csdk CLI

## Usage

```bash
csdk plan-cap list
csdk plan-cap list --where.<field>.<op> <value> --orderBy <values>
csdk plan-cap list --limit 10 --after <cursor>
csdk plan-cap find-first --where.<field>.<op> <value>
csdk plan-cap get --id <UUID>
csdk plan-cap create --capName <String> --planId <UUID> [--capValue <BigInt>]
csdk plan-cap update --id <UUID> [--capName <String>] [--capValue <BigInt>] [--planId <UUID>]
csdk plan-cap delete --id <UUID>
```

## Examples

### List planCap records

```bash
csdk plan-cap list
```

### List planCap records with pagination

```bash
csdk plan-cap list --limit 10 --offset 0
```

### List planCap records with cursor pagination

```bash
csdk plan-cap list --limit 10 --after <cursor>
```

### Find first matching planCap

```bash
csdk plan-cap find-first --where.id.equalTo <value>
```

### List planCap records with field selection

```bash
csdk plan-cap list --select id,id
```

### List planCap records with filtering and ordering

```bash
csdk plan-cap list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a planCap

```bash
csdk plan-cap create --capName <String> --planId <UUID> [--capValue <BigInt>]
```

### Get a planCap by id

```bash
csdk plan-cap get --id <value>
```
