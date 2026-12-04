# billingSubscription

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingSubscription records via csdk CLI

## Usage

```bash
csdk billing-subscription list
csdk billing-subscription list --where.<field>.<op> <value> --orderBy <values>
csdk billing-subscription list --limit 10 --after <cursor>
csdk billing-subscription find-first --where.<field>.<op> <value>
csdk billing-subscription get --id <UUID>
csdk billing-subscription update --id <UUID> [--cancelAt <Datetime>] [--currentPeriodEnd <Datetime>] [--currentPeriodStart <Datetime>] [--entityId <UUID>] [--externalSubscriptionId <String>] [--externalSubscriptionItemId <String>] [--metadata <JSON>] [--provider <String>] [--resourceId <UUID>] [--status <String>]
csdk billing-subscription delete --id <UUID>
```

## Examples

### List billingSubscription records

```bash
csdk billing-subscription list
```

### List billingSubscription records with pagination

```bash
csdk billing-subscription list --limit 10 --offset 0
```

### List billingSubscription records with cursor pagination

```bash
csdk billing-subscription list --limit 10 --after <cursor>
```

### Find first matching billingSubscription

```bash
csdk billing-subscription find-first --where.id.equalTo <value>
```

### List billingSubscription records with field selection

```bash
csdk billing-subscription list --select id,id
```

### List billingSubscription records with filtering and ordering

```bash
csdk billing-subscription list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingSubscription by id

```bash
csdk billing-subscription get --id <value>
```
