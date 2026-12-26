# orgAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentPersonaResource records via csdk CLI

## Usage

```bash
csdk org-agent-persona-resource list
csdk org-agent-persona-resource list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-persona-resource list --limit 10 --after <cursor>
csdk org-agent-persona-resource find-first --where.<field>.<op> <value>
csdk org-agent-persona-resource get --id <UUID>
csdk org-agent-persona-resource create --entityId <UUID> --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-persona-resource update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--entityId <UUID>] [--personaId <UUID>] [--position <Int>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk org-agent-persona-resource delete --id <UUID>
```

## Examples

### List orgAgentPersonaResource records

```bash
csdk org-agent-persona-resource list
```

### List orgAgentPersonaResource records with pagination

```bash
csdk org-agent-persona-resource list --limit 10 --offset 0
```

### List orgAgentPersonaResource records with cursor pagination

```bash
csdk org-agent-persona-resource list --limit 10 --after <cursor>
```

### Find first matching orgAgentPersonaResource

```bash
csdk org-agent-persona-resource find-first --where.id.equalTo <value>
```

### List orgAgentPersonaResource records with field selection

```bash
csdk org-agent-persona-resource list --select id,id
```

### List orgAgentPersonaResource records with filtering and ordering

```bash
csdk org-agent-persona-resource list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentPersonaResource

```bash
csdk org-agent-persona-resource create --entityId <UUID> --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a orgAgentPersonaResource by id

```bash
csdk org-agent-persona-resource get --id <value>
```
