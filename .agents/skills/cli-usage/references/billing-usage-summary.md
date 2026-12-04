# billingUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingUsageSummary records via csdk CLI

## Usage

```bash
csdk billing-usage-summary list
csdk billing-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk billing-usage-summary list --limit 10 --after <cursor>
csdk billing-usage-summary find-first --where.<field>.<op> <value>
csdk billing-usage-summary get --id <UUID>
csdk billing-usage-summary create --entityId <UUID> --meterSlug <String> --periodEnd <Datetime> --periodStart <Datetime> [--creditsConsumed <BigFloat>] [--entityType <String>] [--organizationId <UUID>] [--overageUnits <BigFloat>] [--planLimit <BigFloat>] [--quantityUsed <BigFloat>]
csdk billing-usage-summary update --id <UUID> [--creditsConsumed <BigFloat>] [--entityId <UUID>] [--entityType <String>] [--meterSlug <String>] [--organizationId <UUID>] [--overageUnits <BigFloat>] [--periodEnd <Datetime>] [--periodStart <Datetime>] [--planLimit <BigFloat>] [--quantityUsed <BigFloat>]
csdk billing-usage-summary delete --id <UUID>
```

## Examples

### List billingUsageSummary records

```bash
csdk billing-usage-summary list
```

### List billingUsageSummary records with pagination

```bash
csdk billing-usage-summary list --limit 10 --offset 0
```

### List billingUsageSummary records with cursor pagination

```bash
csdk billing-usage-summary list --limit 10 --after <cursor>
```

### Find first matching billingUsageSummary

```bash
csdk billing-usage-summary find-first --where.id.equalTo <value>
```

### List billingUsageSummary records with field selection

```bash
csdk billing-usage-summary list --select id,id
```

### List billingUsageSummary records with filtering and ordering

```bash
csdk billing-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a billingUsageSummary

```bash
csdk billing-usage-summary create --entityId <UUID> --meterSlug <String> --periodEnd <Datetime> --periodStart <Datetime> [--creditsConsumed <BigFloat>] [--entityType <String>] [--organizationId <UUID>] [--overageUnits <BigFloat>] [--planLimit <BigFloat>] [--quantityUsed <BigFloat>]
```

### Get a billingUsageSummary by id

```bash
csdk billing-usage-summary get --id <value>
```
