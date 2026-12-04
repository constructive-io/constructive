# billingRevenueTrendRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingRevenueTrendRecord records via csdk CLI

## Usage

```bash
csdk billing-revenue-trend-record list
csdk billing-revenue-trend-record list --where.<field>.<op> <value> --orderBy <values>
csdk billing-revenue-trend-record list --limit 10 --after <cursor>
csdk billing-revenue-trend-record find-first --where.<field>.<op> <value>
csdk billing-revenue-trend-record get --id <UUID>
csdk billing-revenue-trend-record update --id <UUID> [--amountMinor <BigInt>] [--currency <String>] [--month <String>]
csdk billing-revenue-trend-record delete --id <UUID>
```

## Examples

### List billingRevenueTrendRecord records

```bash
csdk billing-revenue-trend-record list
```

### List billingRevenueTrendRecord records with pagination

```bash
csdk billing-revenue-trend-record list --limit 10 --offset 0
```

### List billingRevenueTrendRecord records with cursor pagination

```bash
csdk billing-revenue-trend-record list --limit 10 --after <cursor>
```

### Find first matching billingRevenueTrendRecord

```bash
csdk billing-revenue-trend-record find-first --where.id.equalTo <value>
```

### List billingRevenueTrendRecord records with field selection

```bash
csdk billing-revenue-trend-record list --select id,id
```

### List billingRevenueTrendRecord records with filtering and ordering

```bash
csdk billing-revenue-trend-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingRevenueTrendRecord by id

```bash
csdk billing-revenue-trend-record get --id <value>
```
