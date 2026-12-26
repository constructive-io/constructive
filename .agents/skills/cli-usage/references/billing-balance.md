# billingBalance

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingBalance records via csdk CLI

## Usage

```bash
csdk billing-balance list
csdk billing-balance list --where.<field>.<op> <value> --orderBy <values>
csdk billing-balance list --limit 10 --after <cursor>
csdk billing-balance find-first --where.<field>.<op> <value>
csdk billing-balance get --id <UUID>
csdk billing-balance update --id <UUID> [--allowOverflow <Boolean>] [--currentUsage <BigFloat>] [--effectiveLimit <BigFloat>] [--entityId <UUID>] [--meterSlug <String>] [--monthlySpendLimit <BigFloat>] [--monthlySpendUsed <BigFloat>] [--nextExpiresAt <Datetime>] [--periodCredits <BigFloat>] [--periodStart <Datetime>] [--planLimit <BigFloat>] [--purchasedCredits <BigFloat>] [--rolloverCredits <BigFloat>] [--spendPeriodStart <Datetime>]
csdk billing-balance delete --id <UUID>
```

## Examples

### List billingBalance records

```bash
csdk billing-balance list
```

### List billingBalance records with pagination

```bash
csdk billing-balance list --limit 10 --offset 0
```

### List billingBalance records with cursor pagination

```bash
csdk billing-balance list --limit 10 --after <cursor>
```

### Find first matching billingBalance

```bash
csdk billing-balance find-first --where.id.equalTo <value>
```

### List billingBalance records with field selection

```bash
csdk billing-balance list --select id,id
```

### List billingBalance records with filtering and ordering

```bash
csdk billing-balance list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingBalance by id

```bash
csdk billing-balance get --id <value>
```
