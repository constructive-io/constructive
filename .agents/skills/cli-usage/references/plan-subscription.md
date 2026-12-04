# planSubscription

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlanSubscription records via csdk CLI

## Usage

```bash
csdk plan-subscription list
csdk plan-subscription list --where.<field>.<op> <value> --orderBy <values>
csdk plan-subscription list --limit 10 --after <cursor>
csdk plan-subscription find-first --where.<field>.<op> <value>
csdk plan-subscription get --id <UUID>
csdk plan-subscription create --entityId <UUID> --planId <UUID> [--endsAt <Datetime>] [--entityType <String>] [--isActive <Boolean>] [--organizationId <UUID>] [--startsAt <Datetime>]
csdk plan-subscription update --id <UUID> [--endsAt <Datetime>] [--entityId <UUID>] [--entityType <String>] [--isActive <Boolean>] [--organizationId <UUID>] [--planId <UUID>] [--startsAt <Datetime>]
csdk plan-subscription delete --id <UUID>
```

## Examples

### List planSubscription records

```bash
csdk plan-subscription list
```

### List planSubscription records with pagination

```bash
csdk plan-subscription list --limit 10 --offset 0
```

### List planSubscription records with cursor pagination

```bash
csdk plan-subscription list --limit 10 --after <cursor>
```

### Find first matching planSubscription

```bash
csdk plan-subscription find-first --where.id.equalTo <value>
```

### List planSubscription records with field selection

```bash
csdk plan-subscription list --select id,id
```

### List planSubscription records with filtering and ordering

```bash
csdk plan-subscription list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a planSubscription

```bash
csdk plan-subscription create --entityId <UUID> --planId <UUID> [--endsAt <Datetime>] [--entityType <String>] [--isActive <Boolean>] [--organizationId <UUID>] [--startsAt <Datetime>]
```

### Get a planSubscription by id

```bash
csdk plan-subscription get --id <value>
```
