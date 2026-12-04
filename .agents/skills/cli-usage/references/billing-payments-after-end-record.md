# billingPaymentsAfterEndRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingPaymentsAfterEndRecord records via csdk CLI

## Usage

```bash
csdk billing-payments-after-end-record list
csdk billing-payments-after-end-record list --where.<field>.<op> <value> --orderBy <values>
csdk billing-payments-after-end-record list --limit 10 --after <cursor>
csdk billing-payments-after-end-record find-first --where.<field>.<op> <value>
csdk billing-payments-after-end-record get --id <UUID>
csdk billing-payments-after-end-record update --id <UUID> [--amountPaid <BigInt>] [--currency <String>] [--endedAt <Datetime>] [--entityId <UUID>] [--externalInvoiceId <String>] [--externalSubscriptionId <String>] [--hostedInvoiceUrl <String>] [--paidAt <Datetime>]
csdk billing-payments-after-end-record delete --id <UUID>
```

## Examples

### List billingPaymentsAfterEndRecord records

```bash
csdk billing-payments-after-end-record list
```

### List billingPaymentsAfterEndRecord records with pagination

```bash
csdk billing-payments-after-end-record list --limit 10 --offset 0
```

### List billingPaymentsAfterEndRecord records with cursor pagination

```bash
csdk billing-payments-after-end-record list --limit 10 --after <cursor>
```

### Find first matching billingPaymentsAfterEndRecord

```bash
csdk billing-payments-after-end-record find-first --where.id.equalTo <value>
```

### List billingPaymentsAfterEndRecord records with field selection

```bash
csdk billing-payments-after-end-record list --select id,id
```

### List billingPaymentsAfterEndRecord records with filtering and ordering

```bash
csdk billing-payments-after-end-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingPaymentsAfterEndRecord by id

```bash
csdk billing-payments-after-end-record get --id <value>
```
