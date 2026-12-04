# meterDefault

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for MeterDefault records via csdk CLI

## Usage

```bash
csdk meter-default list
csdk meter-default list --where.<field>.<op> <value> --orderBy <values>
csdk meter-default list --limit 10 --after <cursor>
csdk meter-default find-first --where.<field>.<op> <value>
csdk meter-default get --id <UUID>
csdk meter-default create --slug <String> [--categoryMeter <String>] [--creditCost <BigFloat>] [--defaultPlanLimit <BigInt>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--unit <String>]
csdk meter-default update --id <UUID> [--categoryMeter <String>] [--creditCost <BigFloat>] [--defaultPlanLimit <BigInt>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--slug <String>] [--unit <String>]
csdk meter-default delete --id <UUID>
```

## Examples

### List meterDefault records

```bash
csdk meter-default list
```

### List meterDefault records with pagination

```bash
csdk meter-default list --limit 10 --offset 0
```

### List meterDefault records with cursor pagination

```bash
csdk meter-default list --limit 10 --after <cursor>
```

### Find first matching meterDefault

```bash
csdk meter-default find-first --where.id.equalTo <value>
```

### List meterDefault records with field selection

```bash
csdk meter-default list --select id,id
```

### List meterDefault records with filtering and ordering

```bash
csdk meter-default list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a meterDefault

```bash
csdk meter-default create --slug <String> [--categoryMeter <String>] [--creditCost <BigFloat>] [--defaultPlanLimit <BigInt>] [--displayName <String>] [--isActive <Boolean>] [--meterType <String>] [--unit <String>]
```

### Get a meterDefault by id

```bash
csdk meter-default get --id <value>
```
