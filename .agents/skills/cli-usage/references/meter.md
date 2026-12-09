# meter

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for Meter records via csdk CLI

## Usage

```bash
csdk meter list
csdk meter list --where.<field>.<op> <value> --orderBy <values>
csdk meter list --limit 10 --after <cursor>
csdk meter find-first --where.<field>.<op> <value>
csdk meter get --id <UUID>
csdk meter create --slug <String> [--categoryMeter <String>] [--creditCost <BigFloat>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--periodInterval <Interval>] [--rolloverCap <BigInt>] [--unit <String>]
csdk meter update --id <UUID> [--categoryMeter <String>] [--creditCost <BigFloat>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--periodInterval <Interval>] [--rolloverCap <BigInt>] [--slug <String>] [--unit <String>]
csdk meter delete --id <UUID>
```

## Examples

### List meter records

```bash
csdk meter list
```

### List meter records with pagination

```bash
csdk meter list --limit 10 --offset 0
```

### List meter records with cursor pagination

```bash
csdk meter list --limit 10 --after <cursor>
```

### Find first matching meter

```bash
csdk meter find-first --where.id.equalTo <value>
```

### List meter records with field selection

```bash
csdk meter list --select id,id
```

### List meter records with filtering and ordering

```bash
csdk meter list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a meter

```bash
csdk meter create --slug <String> [--categoryMeter <String>] [--creditCost <BigFloat>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--periodInterval <Interval>] [--rolloverCap <BigInt>] [--unit <String>]
```

### Get a meter by id

```bash
csdk meter get --id <value>
```
