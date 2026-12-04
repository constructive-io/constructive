# meterSource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for MeterSource records via csdk CLI

## Usage

```bash
csdk meter-source list
csdk meter-source list --where.<field>.<op> <value> --orderBy <values>
csdk meter-source list --limit 10 --after <cursor>
csdk meter-source find-first --where.<field>.<op> <value>
csdk meter-source get --id <UUID>
csdk meter-source create --dimensionPath <String> --meterSlug <String> --sourceMetric <String> [--aggregationType <String>] [--isActive <Boolean>]
csdk meter-source update --id <UUID> [--aggregationType <String>] [--dimensionPath <String>] [--isActive <Boolean>] [--meterSlug <String>] [--sourceMetric <String>]
csdk meter-source delete --id <UUID>
```

## Examples

### List meterSource records

```bash
csdk meter-source list
```

### List meterSource records with pagination

```bash
csdk meter-source list --limit 10 --offset 0
```

### List meterSource records with cursor pagination

```bash
csdk meter-source list --limit 10 --after <cursor>
```

### Find first matching meterSource

```bash
csdk meter-source find-first --where.id.equalTo <value>
```

### List meterSource records with field selection

```bash
csdk meter-source list --select id,id
```

### List meterSource records with filtering and ordering

```bash
csdk meter-source list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a meterSource

```bash
csdk meter-source create --dimensionPath <String> --meterSlug <String> --sourceMetric <String> [--aggregationType <String>] [--isActive <Boolean>]
```

### Get a meterSource by id

```bash
csdk meter-source get --id <value>
```
