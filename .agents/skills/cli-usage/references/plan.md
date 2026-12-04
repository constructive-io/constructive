# plan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for Plan records via csdk CLI

## Usage

```bash
csdk plan list
csdk plan list --where.<field>.<op> <value> --orderBy <values>
csdk plan list --limit 10 --after <cursor>
csdk plan find-first --where.<field>.<op> <value>
csdk plan get --id <UUID>
csdk plan create --name <String> [--description <String>] [--isActive <Boolean>]
csdk plan update --id <UUID> [--description <String>] [--isActive <Boolean>] [--name <String>]
csdk plan delete --id <UUID>
```

## Examples

### List plan records

```bash
csdk plan list
```

### List plan records with pagination

```bash
csdk plan list --limit 10 --offset 0
```

### List plan records with cursor pagination

```bash
csdk plan list --limit 10 --after <cursor>
```

### Find first matching plan

```bash
csdk plan find-first --where.id.equalTo <value>
```

### List plan records with field selection

```bash
csdk plan list --select id,id
```

### List plan records with filtering and ordering

```bash
csdk plan list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a plan

```bash
csdk plan create --name <String> [--description <String>] [--isActive <Boolean>]
```

### Get a plan by id

```bash
csdk plan get --id <value>
```
