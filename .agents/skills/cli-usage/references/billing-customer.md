# billingCustomer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingCustomer records via csdk CLI

## Usage

```bash
csdk billing-customer list
csdk billing-customer list --where.<field>.<op> <value> --orderBy <values>
csdk billing-customer list --limit 10 --after <cursor>
csdk billing-customer find-first --where.<field>.<op> <value>
csdk billing-customer get --id <UUID>
csdk billing-customer update --id <UUID> [--entityId <UUID>] [--externalCustomerId <String>] [--metadata <JSON>] [--provider <String>]
csdk billing-customer delete --id <UUID>
```

## Examples

### List billingCustomer records

```bash
csdk billing-customer list
```

### List billingCustomer records with pagination

```bash
csdk billing-customer list --limit 10 --offset 0
```

### List billingCustomer records with cursor pagination

```bash
csdk billing-customer list --limit 10 --after <cursor>
```

### Find first matching billingCustomer

```bash
csdk billing-customer find-first --where.id.equalTo <value>
```

### List billingCustomer records with field selection

```bash
csdk billing-customer list --select id,id
```

### List billingCustomer records with filtering and ordering

```bash
csdk billing-customer list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingCustomer by id

```bash
csdk billing-customer get --id <value>
```
