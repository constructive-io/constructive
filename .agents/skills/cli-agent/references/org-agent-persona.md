# orgAgentPersona

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentPersona records via csdk CLI

## Usage

```bash
csdk org-agent-persona list
csdk org-agent-persona list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-persona list --limit 10 --after <cursor>
csdk org-agent-persona find-first --where.<field>.<op> <value>
csdk org-agent-persona get --id <UUID>
csdk org-agent-persona create --entityId <UUID> --name <String> --slug <String> [--config <JSON>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--isActive <Boolean>] [--profilePicture <Image>] [--resources <String>] [--systemPrompt <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-persona update --id <UUID> [--config <JSON>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--entityId <UUID>] [--isActive <Boolean>] [--name <String>] [--profilePicture <Image>] [--resources <String>] [--slug <String>] [--systemPrompt <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-persona delete --id <UUID>
```

## Examples

### List orgAgentPersona records

```bash
csdk org-agent-persona list
```

### List orgAgentPersona records with pagination

```bash
csdk org-agent-persona list --limit 10 --offset 0
```

### List orgAgentPersona records with cursor pagination

```bash
csdk org-agent-persona list --limit 10 --after <cursor>
```

### Find first matching orgAgentPersona

```bash
csdk org-agent-persona find-first --where.id.equalTo <value>
```

### List orgAgentPersona records with field selection

```bash
csdk org-agent-persona list --select id,id
```

### List orgAgentPersona records with filtering and ordering

```bash
csdk org-agent-persona list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentPersona

```bash
csdk org-agent-persona create --entityId <UUID> --name <String> --slug <String> [--config <JSON>] [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--description <String>] [--isActive <Boolean>] [--profilePicture <Image>] [--resources <String>] [--systemPrompt <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a orgAgentPersona by id

```bash
csdk org-agent-persona get --id <value>
```
