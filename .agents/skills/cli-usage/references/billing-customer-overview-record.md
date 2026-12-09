# billingCustomerOverviewRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingCustomerOverviewRecord records via csdk CLI

## Usage

```bash
csdk billing-customer-overview-record list
csdk billing-customer-overview-record list --where.<field>.<op> <value> --orderBy <values>
csdk billing-customer-overview-record list --limit 10 --after <cursor>
csdk billing-customer-overview-record find-first --where.<field>.<op> <value>
csdk billing-customer-overview-record get --id <UUID>
csdk billing-customer-overview-record update --id <UUID> [--customerSince <Datetime>] [--entityId <UUID>] [--externalCustomerId <String>] [--lifecycle <String>] [--live <Boolean>] [--planId <UUID>] [--planStartedAt <Datetime>] [--reviewReason <String>] [--scheduledEffectiveAt <Datetime>] [--scheduledPlanPricingId <UUID>] [--scheduledState <String>] [--usagePeak <BigFloat>]
csdk billing-customer-overview-record delete --id <UUID>
```

## Examples

### List billingCustomerOverviewRecord records

```bash
csdk billing-customer-overview-record list
```

### List billingCustomerOverviewRecord records with pagination

```bash
csdk billing-customer-overview-record list --limit 10 --offset 0
```

### List billingCustomerOverviewRecord records with cursor pagination

```bash
csdk billing-customer-overview-record list --limit 10 --after <cursor>
```

### Find first matching billingCustomerOverviewRecord

```bash
csdk billing-customer-overview-record find-first --where.id.equalTo <value>
```

### List billingCustomerOverviewRecord records with field selection

```bash
csdk billing-customer-overview-record list --select id,id
```

### List billingCustomerOverviewRecord records with filtering and ordering

```bash
csdk billing-customer-overview-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingCustomerOverviewRecord by id

```bash
csdk billing-customer-overview-record get --id <value>
```
