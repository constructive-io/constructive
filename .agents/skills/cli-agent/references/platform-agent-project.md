# platformAgentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentProject records via csdk CLI

## Usage

```bash
csdk platform-agent-project list
csdk platform-agent-project list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-project list --limit 10 --after <cursor>
csdk platform-agent-project find-first --where.<field>.<op> <value>
csdk platform-agent-project get --id <UUID>
csdk platform-agent-project create --name <String> [--ownerId <UUID>] [--visibility <String>]
csdk platform-agent-project update --id <UUID> [--name <String>] [--ownerId <UUID>] [--visibility <String>]
csdk platform-agent-project delete --id <UUID>
```

## Examples

### List platformAgentProject records

```bash
csdk platform-agent-project list
```

### List platformAgentProject records with pagination

```bash
csdk platform-agent-project list --limit 10 --offset 0
```

### List platformAgentProject records with cursor pagination

```bash
csdk platform-agent-project list --limit 10 --after <cursor>
```

### Find first matching platformAgentProject

```bash
csdk platform-agent-project find-first --where.id.equalTo <value>
```

### List platformAgentProject records with field selection

```bash
csdk platform-agent-project list --select id,id
```

### List platformAgentProject records with filtering and ordering

```bash
csdk platform-agent-project list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformAgentProject

```bash
csdk platform-agent-project create --name <String> [--ownerId <UUID>] [--visibility <String>]
```

### Get a platformAgentProject by id

```bash
csdk platform-agent-project get --id <value>
```
