# billingHealth

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingHealth records via csdk CLI

## Usage

```bash
csdk billing-health list
csdk billing-health list --where.<field>.<op> <value> --orderBy <values>
csdk billing-health list --limit 10 --after <cursor>
csdk billing-health find-first --where.<field>.<op> <value>
csdk billing-health get --id <UUID>
csdk billing-health update --id <UUID> [--checkedAt <Datetime>] [--checks <JSON>] [--databaseId <UUID>] [--nextStep <String>] [--ready <Boolean>]
csdk billing-health delete --id <UUID>
```

## Examples

### List billingHealth records

```bash
csdk billing-health list
```

### List billingHealth records with pagination

```bash
csdk billing-health list --limit 10 --offset 0
```

### List billingHealth records with cursor pagination

```bash
csdk billing-health list --limit 10 --after <cursor>
```

### Find first matching billingHealth

```bash
csdk billing-health find-first --where.id.equalTo <value>
```

### List billingHealth records with field selection

```bash
csdk billing-health list --select id,id
```

### List billingHealth records with filtering and ordering

```bash
csdk billing-health list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingHealth by id

```bash
csdk billing-health get --id <value>
```
