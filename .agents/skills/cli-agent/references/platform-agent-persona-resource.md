# platformAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentPersonaResource records via csdk CLI

## Usage

```bash
csdk platform-agent-persona-resource list
csdk platform-agent-persona-resource list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-persona-resource list --limit 10 --after <cursor>
csdk platform-agent-persona-resource find-first --where.<field>.<op> <value>
csdk platform-agent-persona-resource get --id <UUID>
csdk platform-agent-persona-resource create --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-persona-resource update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--personaId <UUID>] [--position <Int>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-persona-resource delete --id <UUID>
```

## Examples

### List platformAgentPersonaResource records

```bash
csdk platform-agent-persona-resource list
```

### List platformAgentPersonaResource records with pagination

```bash
csdk platform-agent-persona-resource list --limit 10 --offset 0
```

### List platformAgentPersonaResource records with cursor pagination

```bash
csdk platform-agent-persona-resource list --limit 10 --after <cursor>
```

### Find first matching platformAgentPersonaResource

```bash
csdk platform-agent-persona-resource find-first --where.id.equalTo <value>
```

### List platformAgentPersonaResource records with field selection

```bash
csdk platform-agent-persona-resource list --select id,id
```

### List platformAgentPersonaResource records with filtering and ordering

```bash
csdk platform-agent-persona-resource list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformAgentPersonaResource

```bash
csdk platform-agent-persona-resource create --personaId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--position <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a platformAgentPersonaResource by id

```bash
csdk platform-agent-persona-resource get --id <value>
```
