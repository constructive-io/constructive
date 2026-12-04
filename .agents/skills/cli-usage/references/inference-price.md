# inferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for InferencePrice records via csdk CLI

## Usage

```bash
csdk inference-price list
csdk inference-price list --where.<field>.<op> <value> --orderBy <values>
csdk inference-price list --limit 10 --after <cursor>
csdk inference-price find-first --where.<field>.<op> <value>
csdk inference-price get --id <UUID>
csdk inference-price create --inputPerMillion <BigFloat> --model <String> --outputPerMillion <BigFloat> --provider <String> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--metadata <JSON>]
csdk inference-price update --id <UUID> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--inputPerMillion <BigFloat>] [--metadata <JSON>] [--model <String>] [--outputPerMillion <BigFloat>] [--provider <String>]
csdk inference-price delete --id <UUID>
```

## Examples

### List inferencePrice records

```bash
csdk inference-price list
```

### List inferencePrice records with pagination

```bash
csdk inference-price list --limit 10 --offset 0
```

### List inferencePrice records with cursor pagination

```bash
csdk inference-price list --limit 10 --after <cursor>
```

### Find first matching inferencePrice

```bash
csdk inference-price find-first --where.id.equalTo <value>
```

### List inferencePrice records with field selection

```bash
csdk inference-price list --select id,id
```

### List inferencePrice records with filtering and ordering

```bash
csdk inference-price list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a inferencePrice

```bash
csdk inference-price create --inputPerMillion <BigFloat> --model <String> --outputPerMillion <BigFloat> --provider <String> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--metadata <JSON>]
```

### Get a inferencePrice by id

```bash
csdk inference-price get --id <value>
```
