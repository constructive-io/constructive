# billingProduct

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingProduct records via csdk CLI

## Usage

```bash
csdk billing-product list
csdk billing-product list --where.<field>.<op> <value> --orderBy <values>
csdk billing-product list --limit 10 --after <cursor>
csdk billing-product find-first --where.<field>.<op> <value>
csdk billing-product get --id <UUID>
csdk billing-product update --id <UUID> [--externalProductId <String>] [--metadata <JSON>] [--provider <String>] [--resourceId <UUID>]
csdk billing-product delete --id <UUID>
```

## Examples

### List billingProduct records

```bash
csdk billing-product list
```

### List billingProduct records with pagination

```bash
csdk billing-product list --limit 10 --offset 0
```

### List billingProduct records with cursor pagination

```bash
csdk billing-product list --limit 10 --after <cursor>
```

### Find first matching billingProduct

```bash
csdk billing-product find-first --where.id.equalTo <value>
```

### List billingProduct records with field selection

```bash
csdk billing-product list --select id,id
```

### List billingProduct records with filtering and ordering

```bash
csdk billing-product list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingProduct by id

```bash
csdk billing-product get --id <value>
```
