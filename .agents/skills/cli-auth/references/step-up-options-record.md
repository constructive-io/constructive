# stepUpOptionsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for StepUpOptionsRecord records via csdk CLI

## Usage

```bash
csdk step-up-options-record list
csdk step-up-options-record list --where.<field>.<op> <value> --orderBy <values>
csdk step-up-options-record list --limit 10 --after <cursor>
csdk step-up-options-record find-first --where.<field>.<op> <value>
csdk step-up-options-record get --id <UUID>
csdk step-up-options-record update --id <UUID> [--acceptsShortcuts <Boolean>] [--attribute <String>] [--channel <String>] [--method <String>] [--serverVerified <Boolean>]
csdk step-up-options-record delete --id <UUID>
```

## Examples

### List stepUpOptionsRecord records

```bash
csdk step-up-options-record list
```

### List stepUpOptionsRecord records with pagination

```bash
csdk step-up-options-record list --limit 10 --offset 0
```

### List stepUpOptionsRecord records with cursor pagination

```bash
csdk step-up-options-record list --limit 10 --after <cursor>
```

### Find first matching stepUpOptionsRecord

```bash
csdk step-up-options-record find-first --where.id.equalTo <value>
```

### List stepUpOptionsRecord records with field selection

```bash
csdk step-up-options-record list --select id,id
```

### List stepUpOptionsRecord records with filtering and ordering

```bash
csdk step-up-options-record list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a stepUpOptionsRecord by id

```bash
csdk step-up-options-record get --id <value>
```
