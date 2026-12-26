# agentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentPersonaResource records via csdk CLI

## Usage

```bash
csdk agent-persona-resource list
csdk agent-persona-resource list --where.<field>.<op> <value> --orderBy <values>
csdk agent-persona-resource list --limit 10 --after <cursor>
csdk agent-persona-resource find-first --where.<field>.<op> <value>
csdk agent-persona-resource get --id <UUID>
csdk agent-persona-resource create --databaseId <UUID> --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-persona-resource update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--databaseId <UUID>] [--personaId <UUID>] [--position <Int>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-persona-resource delete --id <UUID>
```

## Examples

### List agentPersonaResource records

```bash
csdk agent-persona-resource list
```

### List agentPersonaResource records with pagination

```bash
csdk agent-persona-resource list --limit 10 --offset 0
```

### List agentPersonaResource records with cursor pagination

```bash
csdk agent-persona-resource list --limit 10 --after <cursor>
```

### Find first matching agentPersonaResource

```bash
csdk agent-persona-resource find-first --where.id.equalTo <value>
```

### List agentPersonaResource records with field selection

```bash
csdk agent-persona-resource list --select id,id
```

### List agentPersonaResource records with filtering and ordering

```bash
csdk agent-persona-resource list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentPersonaResource

```bash
csdk agent-persona-resource create --databaseId <UUID> --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a agentPersonaResource by id

```bash
csdk agent-persona-resource get --id <value>
```
