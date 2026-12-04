# billingProviderState

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingProviderState records via csdk CLI

## Usage

```bash
csdk billing-provider-state list
csdk billing-provider-state list --where.<field>.<op> <value> --orderBy <values>
csdk billing-provider-state list --limit 10 --after <cursor>
csdk billing-provider-state find-first --where.<field>.<op> <value>
csdk billing-provider-state get --id <UUID>
csdk billing-provider-state update --id <UUID> [--entityId <UUID>] [--externalSubscriptionId <String>] [--graceDeadlineAt <Datetime>] [--lastCheckedAt <Datetime>] [--lastProviderEventAt <Datetime>] [--lifecycle <String>] [--pastDueSince <Datetime>] [--providerStatus <String>] [--reviewReason <String>] [--scheduledEffectiveAt <Datetime>] [--scheduledPlanPricingId <UUID>] [--scheduledState <String>]
csdk billing-provider-state delete --id <UUID>
```

## Examples

### List billingProviderState records

```bash
csdk billing-provider-state list
```

### List billingProviderState records with pagination

```bash
csdk billing-provider-state list --limit 10 --offset 0
```

### List billingProviderState records with cursor pagination

```bash
csdk billing-provider-state list --limit 10 --after <cursor>
```

### Find first matching billingProviderState

```bash
csdk billing-provider-state find-first --where.id.equalTo <value>
```

### List billingProviderState records with field selection

```bash
csdk billing-provider-state list --select id,id
```

### List billingProviderState records with filtering and ordering

```bash
csdk billing-provider-state list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingProviderState by id

```bash
csdk billing-provider-state get --id <value>
```
