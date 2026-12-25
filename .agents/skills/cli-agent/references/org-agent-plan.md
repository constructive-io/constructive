# orgAgentPlan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentPlan records via csdk CLI

## Usage

```bash
csdk org-agent-plan list
csdk org-agent-plan list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-plan list --limit 10 --after <cursor>
csdk org-agent-plan find-first --where.<field>.<op> <value>
csdk org-agent-plan get --id <UUID>
csdk org-agent-plan create --entityId <UUID> --threadId <UUID> --title <String> --visibility <String> [--description <String>] [--ownerId <UUID>] [--status <String>]
csdk org-agent-plan update --id <UUID> [--description <String>] [--entityId <UUID>] [--ownerId <UUID>] [--status <String>] [--threadId <UUID>] [--title <String>] [--visibility <String>]
csdk org-agent-plan delete --id <UUID>
```

## Examples

### List orgAgentPlan records

```bash
csdk org-agent-plan list
```

### List orgAgentPlan records with pagination

```bash
csdk org-agent-plan list --limit 10 --offset 0
```

### List orgAgentPlan records with cursor pagination

```bash
csdk org-agent-plan list --limit 10 --after <cursor>
```

### Find first matching orgAgentPlan

```bash
csdk org-agent-plan find-first --where.id.equalTo <value>
```

### List orgAgentPlan records with field selection

```bash
csdk org-agent-plan list --select id,id
```

### List orgAgentPlan records with filtering and ordering

```bash
csdk org-agent-plan list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentPlan

```bash
csdk org-agent-plan create --entityId <UUID> --threadId <UUID> --title <String> --visibility <String> [--description <String>] [--ownerId <UUID>] [--status <String>]
```

### Get a orgAgentPlan by id

```bash
csdk org-agent-plan get --id <value>
```
