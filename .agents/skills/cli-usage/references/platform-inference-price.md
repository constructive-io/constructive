# platformInferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformInferencePrice records via csdk CLI

## Usage

```bash
csdk platform-inference-price list
csdk platform-inference-price list --where.<field>.<op> <value> --orderBy <values>
csdk platform-inference-price list --limit 10 --after <cursor>
csdk platform-inference-price find-first --where.<field>.<op> <value>
csdk platform-inference-price get --id <UUID>
csdk platform-inference-price create --inputPerMillion <BigFloat> --model <String> --outputPerMillion <BigFloat> --provider <String> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--metadata <JSON>]
csdk platform-inference-price update --id <UUID> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--inputPerMillion <BigFloat>] [--metadata <JSON>] [--model <String>] [--outputPerMillion <BigFloat>] [--provider <String>]
csdk platform-inference-price delete --id <UUID>
```

## Examples

### List platformInferencePrice records

```bash
csdk platform-inference-price list
```

### List platformInferencePrice records with pagination

```bash
csdk platform-inference-price list --limit 10 --offset 0
```

### List platformInferencePrice records with cursor pagination

```bash
csdk platform-inference-price list --limit 10 --after <cursor>
```

### Find first matching platformInferencePrice

```bash
csdk platform-inference-price find-first --where.id.equalTo <value>
```

### List platformInferencePrice records with field selection

```bash
csdk platform-inference-price list --select id,id
```

### List platformInferencePrice records with filtering and ordering

```bash
csdk platform-inference-price list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformInferencePrice

```bash
csdk platform-inference-price create --inputPerMillion <BigFloat> --model <String> --outputPerMillion <BigFloat> --provider <String> [--cacheReadPerMillion <BigFloat>] [--cacheWritePerMillion <BigFloat>] [--currency <String>] [--effectiveFrom <Datetime>] [--effectiveTo <Datetime>] [--metadata <JSON>]
```

### Get a platformInferencePrice by id

```bash
csdk platform-inference-price get --id <value>
```
