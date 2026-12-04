# planLimit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlanLimit records via csdk CLI

## Usage

```bash
csdk plan-limit list
csdk plan-limit list --where.<field>.<op> <value> --orderBy <values>
csdk plan-limit list --limit 10 --after <cursor>
csdk plan-limit find-first --where.<field>.<op> <value>
csdk plan-limit get --id <UUID>
csdk plan-limit create --limitName <String> --maxValue <BigInt> --planId <UUID>
csdk plan-limit update --id <UUID> [--limitName <String>] [--maxValue <BigInt>] [--planId <UUID>]
csdk plan-limit delete --id <UUID>
```

## Examples

### List planLimit records

```bash
csdk plan-limit list
```

### List planLimit records with pagination

```bash
csdk plan-limit list --limit 10 --offset 0
```

### List planLimit records with cursor pagination

```bash
csdk plan-limit list --limit 10 --after <cursor>
```

### Find first matching planLimit

```bash
csdk plan-limit find-first --where.id.equalTo <value>
```

### List planLimit records with field selection

```bash
csdk plan-limit list --select id,id
```

### List planLimit records with filtering and ordering

```bash
csdk plan-limit list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a planLimit

```bash
csdk plan-limit create --limitName <String> --maxValue <BigInt> --planId <UUID>
```

### Get a planLimit by id

```bash
csdk plan-limit get --id <value>
```
