# creditPack

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for CreditPack records via csdk CLI

## Usage

```bash
csdk credit-pack list
csdk credit-pack list --where.<field>.<op> <value> --orderBy <values>
csdk credit-pack list --limit 10 --after <cursor>
csdk credit-pack find-first --where.<field>.<op> <value>
csdk credit-pack get --id <UUID>
csdk credit-pack create --amount <BigInt> --displayName <String> --meterId <UUID> --price <BigInt> --slug <String> [--creditType <String>] [--currency <String>] [--description <String>] [--expiresAfter <Interval>] [--isActive <Boolean>]
csdk credit-pack update --id <UUID> [--amount <BigInt>] [--creditType <String>] [--currency <String>] [--description <String>] [--displayName <String>] [--expiresAfter <Interval>] [--isActive <Boolean>] [--meterId <UUID>] [--price <BigInt>] [--slug <String>]
csdk credit-pack delete --id <UUID>
```

## Examples

### List creditPack records

```bash
csdk credit-pack list
```

### List creditPack records with pagination

```bash
csdk credit-pack list --limit 10 --offset 0
```

### List creditPack records with cursor pagination

```bash
csdk credit-pack list --limit 10 --after <cursor>
```

### Find first matching creditPack

```bash
csdk credit-pack find-first --where.id.equalTo <value>
```

### List creditPack records with field selection

```bash
csdk credit-pack list --select id,id
```

### List creditPack records with filtering and ordering

```bash
csdk credit-pack list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a creditPack

```bash
csdk credit-pack create --amount <BigInt> --displayName <String> --meterId <UUID> --price <BigInt> --slug <String> [--creditType <String>] [--currency <String>] [--description <String>] [--expiresAfter <Interval>] [--isActive <Boolean>]
```

### Get a creditPack by id

```bash
csdk credit-pack get --id <value>
```
