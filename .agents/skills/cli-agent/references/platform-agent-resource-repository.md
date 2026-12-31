# platformAgentResourceRepository

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentResourceRepository records via csdk CLI

## Usage

```bash
csdk platform-agent-resource-repository list
csdk platform-agent-resource-repository list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-resource-repository list --limit 10 --after <cursor>
csdk platform-agent-resource-repository find-first --where.<field>.<op> <value>
csdk platform-agent-resource-repository get --id <UUID>
csdk platform-agent-resource-repository create --repositoryId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--priority <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource-repository update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--priority <Int>] [--repositoryId <UUID>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource-repository delete --id <UUID>
```

## Examples

### List platformAgentResourceRepository records

```bash
csdk platform-agent-resource-repository list
```

### List platformAgentResourceRepository records with pagination

```bash
csdk platform-agent-resource-repository list --limit 10 --offset 0
```

### List platformAgentResourceRepository records with cursor pagination

```bash
csdk platform-agent-resource-repository list --limit 10 --after <cursor>
```

### Find first matching platformAgentResourceRepository

```bash
csdk platform-agent-resource-repository find-first --where.id.equalTo <value>
```

### List platformAgentResourceRepository records with field selection

```bash
csdk platform-agent-resource-repository list --select id,id
```

### List platformAgentResourceRepository records with filtering and ordering

```bash
csdk platform-agent-resource-repository list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformAgentResourceRepository

```bash
csdk platform-agent-resource-repository create --repositoryId <UUID> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--priority <Int>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a platformAgentResourceRepository by id

```bash
csdk platform-agent-resource-repository get --id <value>
```
