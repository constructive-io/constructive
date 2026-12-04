# inferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for InferenceUsageSummary records via csdk CLI

## Usage

```bash
csdk inference-usage-summary list
csdk inference-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk inference-usage-summary list --limit 10 --after <cursor>
csdk inference-usage-summary find-first --where.<field>.<op> <value>
csdk inference-usage-summary get --id <UUID>
csdk inference-usage-summary create --databaseId <UUID> --date <Date> --model <String> --operation <String> --service <String> [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
csdk inference-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--entityId <UUID>] [--entityType <String>] [--model <String>] [--operation <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--service <String>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
csdk inference-usage-summary delete --id <UUID>
```

## Examples

### List inferenceUsageSummary records

```bash
csdk inference-usage-summary list
```

### List inferenceUsageSummary records with pagination

```bash
csdk inference-usage-summary list --limit 10 --offset 0
```

### List inferenceUsageSummary records with cursor pagination

```bash
csdk inference-usage-summary list --limit 10 --after <cursor>
```

### Find first matching inferenceUsageSummary

```bash
csdk inference-usage-summary find-first --where.id.equalTo <value>
```

### List inferenceUsageSummary records with field selection

```bash
csdk inference-usage-summary list --select id,id
```

### List inferenceUsageSummary records with filtering and ordering

```bash
csdk inference-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a inferenceUsageSummary

```bash
csdk inference-usage-summary create --databaseId <UUID> --date <Date> --model <String> --operation <String> --service <String> [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
```

### Get a inferenceUsageSummary by id

```bash
csdk inference-usage-summary get --id <value>
```
