# billingRefund

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingRefund records via csdk CLI

## Usage

```bash
csdk billing-refund list
csdk billing-refund list --where.<field>.<op> <value> --orderBy <values>
csdk billing-refund list --limit 10 --after <cursor>
csdk billing-refund find-first --where.<field>.<op> <value>
csdk billing-refund get --id <UUID>
csdk billing-refund update --id <UUID> [--amount <BigInt>] [--creditAmount <BigInt>] [--currency <String>] [--entityId <UUID>] [--externalChargeId <String>] [--externalRefundId <String>] [--metadata <JSON>] [--meterSlug <String>] [--provider <String>] [--reason <String>] [--status <String>]
csdk billing-refund delete --id <UUID>
```

## Examples

### List billingRefund records

```bash
csdk billing-refund list
```

### List billingRefund records with pagination

```bash
csdk billing-refund list --limit 10 --offset 0
```

### List billingRefund records with cursor pagination

```bash
csdk billing-refund list --limit 10 --after <cursor>
```

### Find first matching billingRefund

```bash
csdk billing-refund find-first --where.id.equalTo <value>
```

### List billingRefund records with field selection

```bash
csdk billing-refund list --select id,id
```

### List billingRefund records with filtering and ordering

```bash
csdk billing-refund list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingRefund by id

```bash
csdk billing-refund get --id <value>
```
