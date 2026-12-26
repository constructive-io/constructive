# agentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentThreadRead records via csdk CLI

## Usage

```bash
csdk agent-thread-read list
csdk agent-thread-read list --where.<field>.<op> <value> --orderBy <values>
csdk agent-thread-read list --limit 10 --after <cursor>
csdk agent-thread-read find-first --where.<field>.<op> <value>
csdk agent-thread-read get --id <UUID>
csdk agent-thread-read create --actorId <UUID> --databaseId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
csdk agent-thread-read update --id <UUID> [--actorId <UUID>] [--databaseId <UUID>] [--seenAt <Datetime>] [--threadId <UUID>] [--visibility <String>]
csdk agent-thread-read delete --id <UUID>
```

## Examples

### List agentThreadRead records

```bash
csdk agent-thread-read list
```

### List agentThreadRead records with pagination

```bash
csdk agent-thread-read list --limit 10 --offset 0
```

### List agentThreadRead records with cursor pagination

```bash
csdk agent-thread-read list --limit 10 --after <cursor>
```

### Find first matching agentThreadRead

```bash
csdk agent-thread-read find-first --where.id.equalTo <value>
```

### List agentThreadRead records with field selection

```bash
csdk agent-thread-read list --select id,id
```

### List agentThreadRead records with filtering and ordering

```bash
csdk agent-thread-read list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentThreadRead

```bash
csdk agent-thread-read create --actorId <UUID> --databaseId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
```

### Get a agentThreadRead by id

```bash
csdk agent-thread-read get --id <value>
```
