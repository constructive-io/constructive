# billingOperation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for BillingOperation records via csdk CLI

## Usage

```bash
csdk billing-operation list
csdk billing-operation list --where.<field>.<op> <value> --orderBy <values>
csdk billing-operation list --limit 10 --after <cursor>
csdk billing-operation find-first --where.<field>.<op> <value>
csdk billing-operation get --id <UUID>
csdk billing-operation update --id <UUID> [--action <String>] [--createdBy <UUID>] [--deadlineAt <Datetime>] [--entityId <UUID>] [--errorCode <String>] [--providerReference <String>] [--retryable <Boolean>] [--state <String>]
csdk billing-operation delete --id <UUID>
```

## Examples

### List billingOperation records

```bash
csdk billing-operation list
```

### List billingOperation records with pagination

```bash
csdk billing-operation list --limit 10 --offset 0
```

### List billingOperation records with cursor pagination

```bash
csdk billing-operation list --limit 10 --after <cursor>
```

### Find first matching billingOperation

```bash
csdk billing-operation find-first --where.id.equalTo <value>
```

### List billingOperation records with field selection

```bash
csdk billing-operation list --select id,id
```

### List billingOperation records with filtering and ordering

```bash
csdk billing-operation list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a billingOperation by id

```bash
csdk billing-operation get --id <value>
```
