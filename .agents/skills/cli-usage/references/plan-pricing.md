# planPricing

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlanPricing records via csdk CLI

## Usage

```bash
csdk plan-pricing list
csdk plan-pricing list --where.<field>.<op> <value> --orderBy <values>
csdk plan-pricing list --limit 10 --after <cursor>
csdk plan-pricing find-first --where.<field>.<op> <value>
csdk plan-pricing get --id <UUID>
csdk plan-pricing create --billingInterval <String> --planId <UUID> --price <BigInt> [--currency <String>] [--discountPercent <BigFloat>] [--isActive <Boolean>] [--usageType <String>]
csdk plan-pricing update --id <UUID> [--billingInterval <String>] [--currency <String>] [--discountPercent <BigFloat>] [--isActive <Boolean>] [--planId <UUID>] [--price <BigInt>] [--usageType <String>]
csdk plan-pricing delete --id <UUID>
```

## Examples

### List planPricing records

```bash
csdk plan-pricing list
```

### List planPricing records with pagination

```bash
csdk plan-pricing list --limit 10 --offset 0
```

### List planPricing records with cursor pagination

```bash
csdk plan-pricing list --limit 10 --after <cursor>
```

### Find first matching planPricing

```bash
csdk plan-pricing find-first --where.id.equalTo <value>
```

### List planPricing records with field selection

```bash
csdk plan-pricing list --select id,id
```

### List planPricing records with filtering and ordering

```bash
csdk plan-pricing list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a planPricing

```bash
csdk plan-pricing create --billingInterval <String> --planId <UUID> --price <BigInt> [--currency <String>] [--discountPercent <BigFloat>] [--isActive <Boolean>] [--usageType <String>]
```

### Get a planPricing by id

```bash
csdk plan-pricing get --id <value>
```
