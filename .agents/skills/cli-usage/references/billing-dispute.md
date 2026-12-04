# billingDispute

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingDispute records via csdk CLI

## Usage

```bash
csdk billing-dispute list
csdk billing-dispute list --where.<field>.<op> <value> --orderBy <values>
csdk billing-dispute list --limit 10 --after <cursor>
csdk billing-dispute find-first --where.<field>.<op> <value>
csdk billing-dispute get --id <UUID>
csdk billing-dispute update --id <UUID> [--amount <BigInt>] [--closedAt <Datetime>] [--creditAmount <BigInt>] [--creditsReversed <Boolean>] [--currency <String>] [--entityId <UUID>] [--evidenceDueBy <Datetime>] [--externalChargeId <String>] [--externalDisputeId <String>] [--metadata <JSON>] [--meterSlug <String>] [--openedAt <Datetime>] [--provider <String>] [--reason <String>] [--status <String>]
csdk billing-dispute delete --id <UUID>
```

## Examples

### List billingDispute records

```bash
csdk billing-dispute list
```

### List billingDispute records with pagination

```bash
csdk billing-dispute list --limit 10 --offset 0
```

### List billingDispute records with cursor pagination

```bash
csdk billing-dispute list --limit 10 --after <cursor>
```

### Find first matching billingDispute

```bash
csdk billing-dispute find-first --where.id.equalTo <value>
```

### List billingDispute records with field selection

```bash
csdk billing-dispute list --select id,id
```

### List billingDispute records with filtering and ordering

```bash
csdk billing-dispute list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingDispute by id

```bash
csdk billing-dispute get --id <value>
```
