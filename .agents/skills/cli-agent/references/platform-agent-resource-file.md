# platformAgentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentResourceFile records via csdk CLI

## Usage

```bash
csdk platform-agent-resource-file list
csdk platform-agent-resource-file list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-resource-file list --limit 10 --after <cursor>
csdk platform-agent-resource-file find-first --where.<field>.<op> <value>
csdk platform-agent-resource-file get --id <UUID>
csdk platform-agent-resource-file create --file <Upload> --path <String> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource-file update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--file <Upload>] [--path <String>] [--resourceId <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk platform-agent-resource-file delete --id <UUID>
```

## Examples

### List platformAgentResourceFile records

```bash
csdk platform-agent-resource-file list
```

### List platformAgentResourceFile records with pagination

```bash
csdk platform-agent-resource-file list --limit 10 --offset 0
```

### List platformAgentResourceFile records with cursor pagination

```bash
csdk platform-agent-resource-file list --limit 10 --after <cursor>
```

### Find first matching platformAgentResourceFile

```bash
csdk platform-agent-resource-file find-first --where.id.equalTo <value>
```

### List platformAgentResourceFile records with field selection

```bash
csdk platform-agent-resource-file list --select id,id
```

### List platformAgentResourceFile records with filtering and ordering

```bash
csdk platform-agent-resource-file list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformAgentResourceFile

```bash
csdk platform-agent-resource-file create --file <Upload> --path <String> --resourceId <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a platformAgentResourceFile by id

```bash
csdk platform-agent-resource-file get --id <value>
```
