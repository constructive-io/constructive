# agentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentResourceFile records via csdk CLI

## Usage

```bash
csdk agent-resource-file list
csdk agent-resource-file list --where.<field>.<op> <value> --orderBy <values>
csdk agent-resource-file list --limit 10 --after <cursor>
csdk agent-resource-file find-first --where.<field>.<op> <value>
csdk agent-resource-file get --id <UUID>
csdk agent-resource-file create --databaseId <UUID> --file <Upload> --path <String> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-resource-file update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--databaseId <UUID>] [--file <Upload>] [--path <String>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk agent-resource-file delete --id <UUID>
```

## Examples

### List agentResourceFile records

```bash
csdk agent-resource-file list
```

### List agentResourceFile records with pagination

```bash
csdk agent-resource-file list --limit 10 --offset 0
```

### List agentResourceFile records with cursor pagination

```bash
csdk agent-resource-file list --limit 10 --after <cursor>
```

### Find first matching agentResourceFile

```bash
csdk agent-resource-file find-first --where.id.equalTo <value>
```

### List agentResourceFile records with field selection

```bash
csdk agent-resource-file list --select id,id
```

### List agentResourceFile records with filtering and ordering

```bash
csdk agent-resource-file list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentResourceFile

```bash
csdk agent-resource-file create --databaseId <UUID> --file <Upload> --path <String> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a agentResourceFile by id

```bash
csdk agent-resource-file get --id <value>
```
