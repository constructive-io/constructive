# orgAgentPrompt

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentPrompt records via csdk CLI

## Usage

```bash
csdk org-agent-prompt list
csdk org-agent-prompt list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-prompt list --limit 10 --after <cursor>
csdk org-agent-prompt find-first --where.<field>.<op> <value>
csdk org-agent-prompt get --id <UUID>
csdk org-agent-prompt create --content <String> --entityId <UUID> --name <String> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--isDefault <Boolean>] [--metadata <JSON>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-prompt update --id <UUID> [--content <String>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--entityId <UUID>] [--isDefault <Boolean>] [--metadata <JSON>] [--name <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-prompt delete --id <UUID>
```

## Examples

### List orgAgentPrompt records

```bash
csdk org-agent-prompt list
```

### List orgAgentPrompt records with pagination

```bash
csdk org-agent-prompt list --limit 10 --offset 0
```

### List orgAgentPrompt records with cursor pagination

```bash
csdk org-agent-prompt list --limit 10 --after <cursor>
```

### Find first matching orgAgentPrompt

```bash
csdk org-agent-prompt find-first --where.id.equalTo <value>
```

### List orgAgentPrompt records with field selection

```bash
csdk org-agent-prompt list --select id,id
```

### List orgAgentPrompt records with filtering and ordering

```bash
csdk org-agent-prompt list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentPrompt

```bash
csdk org-agent-prompt create --content <String> --entityId <UUID> --name <String> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--isDefault <Boolean>] [--metadata <JSON>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a orgAgentPrompt by id

```bash
csdk org-agent-prompt get --id <value>
```
