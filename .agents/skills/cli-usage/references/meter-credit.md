# meterCredit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for MeterCredit records via csdk CLI

## Usage

```bash
csdk meter-credit list
csdk meter-credit list --where.<field>.<op> <value> --orderBy <values>
csdk meter-credit list --limit 10 --after <cursor>
csdk meter-credit find-first --where.<field>.<op> <value>
csdk meter-credit get --id <UUID>
csdk meter-credit create --amount <BigInt> --entityId <UUID> --meterId <UUID> [--creditType <String>] [--entityType <String>] [--expiresAt <Datetime>] [--externalEventId <String>] [--ledgerEntryType <String>] [--organizationId <UUID>] [--provider <String>] [--reason <String>] [--remaining <BigFloat>]
csdk meter-credit update --id <UUID> [--amount <BigInt>] [--creditType <String>] [--entityId <UUID>] [--entityType <String>] [--expiresAt <Datetime>] [--externalEventId <String>] [--ledgerEntryType <String>] [--meterId <UUID>] [--organizationId <UUID>] [--provider <String>] [--reason <String>] [--remaining <BigFloat>]
csdk meter-credit delete --id <UUID>
```

## Examples

### List meterCredit records

```bash
csdk meter-credit list
```

### List meterCredit records with pagination

```bash
csdk meter-credit list --limit 10 --offset 0
```

### List meterCredit records with cursor pagination

```bash
csdk meter-credit list --limit 10 --after <cursor>
```

### Find first matching meterCredit

```bash
csdk meter-credit find-first --where.id.equalTo <value>
```

### List meterCredit records with field selection

```bash
csdk meter-credit list --select id,id
```

### List meterCredit records with filtering and ordering

```bash
csdk meter-credit list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a meterCredit

```bash
csdk meter-credit create --amount <BigInt> --entityId <UUID> --meterId <UUID> [--creditType <String>] [--entityType <String>] [--expiresAt <Datetime>] [--externalEventId <String>] [--ledgerEntryType <String>] [--organizationId <UUID>] [--provider <String>] [--reason <String>] [--remaining <BigFloat>]
```

### Get a meterCredit by id

```bash
csdk meter-credit get --id <value>
```
