# billingInvoice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingInvoice records via csdk CLI

## Usage

```bash
csdk billing-invoice list
csdk billing-invoice list --where.<field>.<op> <value> --orderBy <values>
csdk billing-invoice list --limit 10 --after <cursor>
csdk billing-invoice find-first --where.<field>.<op> <value>
csdk billing-invoice get --id <UUID>
csdk billing-invoice update --id <UUID> [--amountDue <BigInt>] [--amountPaid <BigInt>] [--billingReason <String>] [--currency <String>] [--entityId <UUID>] [--externalCustomerId <String>] [--externalInvoiceId <String>] [--externalSubscriptionId <String>] [--hostedInvoiceUrl <String>] [--invoicePdf <String>] [--metadata <JSON>] [--paidAt <Datetime>] [--periodEnd <Datetime>] [--periodStart <Datetime>] [--provider <String>] [--status <String>] [--voidedAt <Datetime>]
csdk billing-invoice delete --id <UUID>
```

## Examples

### List billingInvoice records

```bash
csdk billing-invoice list
```

### List billingInvoice records with pagination

```bash
csdk billing-invoice list --limit 10 --offset 0
```

### List billingInvoice records with cursor pagination

```bash
csdk billing-invoice list --limit 10 --after <cursor>
```

### Find first matching billingInvoice

```bash
csdk billing-invoice find-first --where.id.equalTo <value>
```

### List billingInvoice records with field selection

```bash
csdk billing-invoice list --select id,id
```

### List billingInvoice records with filtering and ordering

```bash
csdk billing-invoice list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingInvoice by id

```bash
csdk billing-invoice get --id <value>
```
