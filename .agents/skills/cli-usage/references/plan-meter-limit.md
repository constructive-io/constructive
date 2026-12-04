# planMeterLimit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlanMeterLimit records via csdk CLI

## Usage

```bash
csdk plan-meter-limit list
csdk plan-meter-limit list --where.<field>.<op> <value> --orderBy <values>
csdk plan-meter-limit list --limit 10 --after <cursor>
csdk plan-meter-limit find-first --where.<field>.<op> <value>
csdk plan-meter-limit get --id <UUID>
csdk plan-meter-limit create --meterSlug <String> --planId <UUID> --planLimit <BigInt>
csdk plan-meter-limit update --id <UUID> [--meterSlug <String>] [--planId <UUID>] [--planLimit <BigInt>]
csdk plan-meter-limit delete --id <UUID>
```

## Examples

### List planMeterLimit records

```bash
csdk plan-meter-limit list
```

### List planMeterLimit records with pagination

```bash
csdk plan-meter-limit list --limit 10 --offset 0
```

### List planMeterLimit records with cursor pagination

```bash
csdk plan-meter-limit list --limit 10 --after <cursor>
```

### Find first matching planMeterLimit

```bash
csdk plan-meter-limit find-first --where.id.equalTo <value>
```

### List planMeterLimit records with field selection

```bash
csdk plan-meter-limit list --select id,id
```

### List planMeterLimit records with filtering and ordering

```bash
csdk plan-meter-limit list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a planMeterLimit

```bash
csdk plan-meter-limit create --meterSlug <String> --planId <UUID> --planLimit <BigInt>
```

### Get a planMeterLimit by id

```bash
csdk plan-meter-limit get --id <value>
```
