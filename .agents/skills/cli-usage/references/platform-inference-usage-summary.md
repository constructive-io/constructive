# platformInferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformInferenceUsageSummary records via csdk CLI

## Usage

```bash
csdk platform-inference-usage-summary list
csdk platform-inference-usage-summary list --where.<field>.<op> <value> --orderBy <values>
csdk platform-inference-usage-summary list --limit 10 --after <cursor>
csdk platform-inference-usage-summary find-first --where.<field>.<op> <value>
csdk platform-inference-usage-summary get --id <UUID>
csdk platform-inference-usage-summary create --databaseId <UUID> --date <Date> --model <String> --operation <String> --service <String> [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
csdk platform-inference-usage-summary update --id <UUID> [--databaseId <UUID>] [--date <Date>] [--entityId <UUID>] [--entityType <String>] [--model <String>] [--operation <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--service <String>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
csdk platform-inference-usage-summary delete --id <UUID>
```

## Examples

### List platformInferenceUsageSummary records

```bash
csdk platform-inference-usage-summary list
```

### List platformInferenceUsageSummary records with pagination

```bash
csdk platform-inference-usage-summary list --limit 10 --offset 0
```

### List platformInferenceUsageSummary records with cursor pagination

```bash
csdk platform-inference-usage-summary list --limit 10 --after <cursor>
```

### Find first matching platformInferenceUsageSummary

```bash
csdk platform-inference-usage-summary find-first --where.id.equalTo <value>
```

### List platformInferenceUsageSummary records with field selection

```bash
csdk platform-inference-usage-summary list --select id,id
```

### List platformInferenceUsageSummary records with filtering and ordering

```bash
csdk platform-inference-usage-summary list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformInferenceUsageSummary

```bash
csdk platform-inference-usage-summary create --databaseId <UUID> --date <Date> --model <String> --operation <String> --service <String> [--entityId <UUID>] [--entityType <String>] [--organizationId <UUID>] [--requestCount <BigInt>] [--totalLatencyMs <BigInt>] [--totalTokens <BigInt>]
```

### Get a platformInferenceUsageSummary by id

```bash
csdk platform-inference-usage-summary get --id <value>
```
