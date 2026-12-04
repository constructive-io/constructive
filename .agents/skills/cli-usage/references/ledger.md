# ledger

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for Ledger records via csdk CLI

## Usage

```bash
csdk ledger list
csdk ledger list --where.<field>.<op> <value> --orderBy <values>
csdk ledger list --limit 10 --after <cursor>
csdk ledger find-first --where.<field>.<op> <value>
csdk ledger get --id <UUID>
csdk ledger create --delta <BigFloat> --entityId <UUID> --meterSlug <String> --usageAfter <BigFloat> [--entityType <String>] [--entryType <String>] [--idempotencyKey <String>] [--ledgerClass <String>] [--metadata <JSON>] [--organizationId <UUID>] [--sourceId <String>] [--sourceType <String>]
csdk ledger update --id <UUID> [--delta <BigFloat>] [--entityId <UUID>] [--entityType <String>] [--entryType <String>] [--idempotencyKey <String>] [--ledgerClass <String>] [--metadata <JSON>] [--meterSlug <String>] [--organizationId <UUID>] [--sourceId <String>] [--sourceType <String>] [--usageAfter <BigFloat>]
csdk ledger delete --id <UUID>
```

## Examples

### List ledger records

```bash
csdk ledger list
```

### List ledger records with pagination

```bash
csdk ledger list --limit 10 --offset 0
```

### List ledger records with cursor pagination

```bash
csdk ledger list --limit 10 --after <cursor>
```

### Find first matching ledger

```bash
csdk ledger find-first --where.id.equalTo <value>
```

### List ledger records with field selection

```bash
csdk ledger list --select id,id
```

### List ledger records with filtering and ordering

```bash
csdk ledger list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a ledger

```bash
csdk ledger create --delta <BigFloat> --entityId <UUID> --meterSlug <String> --usageAfter <BigFloat> [--entityType <String>] [--entryType <String>] [--idempotencyKey <String>] [--ledgerClass <String>] [--metadata <JSON>] [--organizationId <UUID>] [--sourceId <String>] [--sourceType <String>]
```

### Get a ledger by id

```bash
csdk ledger get --id <value>
```
