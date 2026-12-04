# billingPrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingPrice records via csdk CLI

## Usage

```bash
csdk billing-price list
csdk billing-price list --where.<field>.<op> <value> --orderBy <values>
csdk billing-price list --limit 10 --after <cursor>
csdk billing-price find-first --where.<field>.<op> <value>
csdk billing-price get --id <UUID>
csdk billing-price update --id <UUID> [--externalPriceId <String>] [--metadata <JSON>] [--provider <String>] [--resourceId <UUID>]
csdk billing-price delete --id <UUID>
```

## Examples

### List billingPrice records

```bash
csdk billing-price list
```

### List billingPrice records with pagination

```bash
csdk billing-price list --limit 10 --offset 0
```

### List billingPrice records with cursor pagination

```bash
csdk billing-price list --limit 10 --after <cursor>
```

### Find first matching billingPrice

```bash
csdk billing-price find-first --where.id.equalTo <value>
```

### List billingPrice records with field selection

```bash
csdk billing-price list --select id,id
```

### List billingPrice records with filtering and ordering

```bash
csdk billing-price list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingPrice by id

```bash
csdk billing-price get --id <value>
```
