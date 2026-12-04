# billingRevenueSummaryRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingRevenueSummaryRecord records via csdk CLI

## Usage

```bash
csdk billing-revenue-summary-record list
csdk billing-revenue-summary-record list --where.<field>.<op> <value> --orderBy <values>
csdk billing-revenue-summary-record list --limit 10 --after <cursor>
csdk billing-revenue-summary-record find-first --where.<field>.<op> <value>
csdk billing-revenue-summary-record get --id <UUID>
csdk billing-revenue-summary-record update --id <UUID> [--currency <String>] [--customers <BigInt>] [--lifecycle <String>] [--mrrMinor <BigInt>] [--paying <BigInt>] [--planId <UUID>]
csdk billing-revenue-summary-record delete --id <UUID>
```

## Examples

### List billingRevenueSummaryRecord records

```bash
csdk billing-revenue-summary-record list
```

### List billingRevenueSummaryRecord records with pagination

```bash
csdk billing-revenue-summary-record list --limit 10 --offset 0
```

### List billingRevenueSummaryRecord records with cursor pagination

```bash
csdk billing-revenue-summary-record list --limit 10 --after <cursor>
```

### Find first matching billingRevenueSummaryRecord

```bash
csdk billing-revenue-summary-record find-first --where.id.equalTo <value>
```

### List billingRevenueSummaryRecord records with field selection

```bash
csdk billing-revenue-summary-record list --select id,id
```

### List billingRevenueSummaryRecord records with filtering and ordering

```bash
csdk billing-revenue-summary-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingRevenueSummaryRecord by id

```bash
csdk billing-revenue-summary-record get --id <value>
```
