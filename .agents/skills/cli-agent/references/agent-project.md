# agentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentProject records via csdk CLI

## Usage

```bash
csdk agent-project list
csdk agent-project list --where.<field>.<op> <value> --orderBy <values>
csdk agent-project list --limit 10 --after <cursor>
csdk agent-project find-first --where.<field>.<op> <value>
csdk agent-project get --id <UUID>
csdk agent-project create --databaseId <UUID> --name <String> [--ownerId <UUID>] [--primaryDatabaseId <UUID>] [--visibility <String>]
csdk agent-project update --id <UUID> [--databaseId <UUID>] [--name <String>] [--ownerId <UUID>] [--primaryDatabaseId <UUID>] [--visibility <String>]
csdk agent-project delete --id <UUID>
```

## Examples

### List agentProject records

```bash
csdk agent-project list
```

### List agentProject records with pagination

```bash
csdk agent-project list --limit 10 --offset 0
```

### List agentProject records with cursor pagination

```bash
csdk agent-project list --limit 10 --after <cursor>
```

### Find first matching agentProject

```bash
csdk agent-project find-first --where.id.equalTo <value>
```

### List agentProject records with field selection

```bash
csdk agent-project list --select id,id
```

### List agentProject records with filtering and ordering

```bash
csdk agent-project list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentProject

```bash
csdk agent-project create --databaseId <UUID> --name <String> [--ownerId <UUID>] [--primaryDatabaseId <UUID>] [--visibility <String>]
```

### Get a agentProject by id

```bash
csdk agent-project get --id <value>
```
