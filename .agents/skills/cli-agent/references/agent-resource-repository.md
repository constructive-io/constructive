# agentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentResourceRepository records via csdk CLI

## Usage

```bash
csdk agent-resource-repository list
csdk agent-resource-repository list --where.<field>.<op> <value> --orderBy <values>
csdk agent-resource-repository list --limit 10 --after <cursor>
csdk agent-resource-repository find-first --where.<field>.<op> <value>
csdk agent-resource-repository get --id <UUID>
csdk agent-resource-repository create --databaseId <UUID> --repositoryId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--priority <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-resource-repository update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--databaseId <UUID>] [--priority <Int>] [--repositoryId <UUID>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-resource-repository delete --id <UUID>
```

## Examples

### List agentResourceRepository records

```bash
csdk agent-resource-repository list
```

### List agentResourceRepository records with pagination

```bash
csdk agent-resource-repository list --limit 10 --offset 0
```

### List agentResourceRepository records with cursor pagination

```bash
csdk agent-resource-repository list --limit 10 --after <cursor>
```

### Find first matching agentResourceRepository

```bash
csdk agent-resource-repository find-first --where.id.equalTo <value>
```

### List agentResourceRepository records with field selection

```bash
csdk agent-resource-repository list --select id,id
```

### List agentResourceRepository records with filtering and ordering

```bash
csdk agent-resource-repository list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentResourceRepository

```bash
csdk agent-resource-repository create --databaseId <UUID> --repositoryId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--priority <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a agentResourceRepository by id

```bash
csdk agent-resource-repository get --id <value>
```
