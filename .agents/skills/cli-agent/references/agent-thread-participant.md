# agentThreadParticipant

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for AgentThreadParticipant records via csdk CLI

## Usage

```bash
csdk agent-thread-participant list
csdk agent-thread-participant list --where.<field>.<op> <value> --orderBy <values>
csdk agent-thread-participant list --limit 10 --after <cursor>
csdk agent-thread-participant find-first --where.<field>.<op> <value>
csdk agent-thread-participant get --id <UUID>
csdk agent-thread-participant create --agentId <UUID> --databaseId <UUID> --ownerId <UUID> --threadId <UUID> --visibility <String>
csdk agent-thread-participant update --id <UUID> [--agentId <UUID>] [--databaseId <UUID>] [--ownerId <UUID>] [--threadId <UUID>] [--visibility <String>]
csdk agent-thread-participant delete --id <UUID>
```

## Examples

### List agentThreadParticipant records

```bash
csdk agent-thread-participant list
```

### List agentThreadParticipant records with pagination

```bash
csdk agent-thread-participant list --limit 10 --offset 0
```

### List agentThreadParticipant records with cursor pagination

```bash
csdk agent-thread-participant list --limit 10 --after <cursor>
```

### Find first matching agentThreadParticipant

```bash
csdk agent-thread-participant find-first --where.id.equalTo <value>
```

### List agentThreadParticipant records with field selection

```bash
csdk agent-thread-participant list --select id,id
```

### List agentThreadParticipant records with filtering and ordering

```bash
csdk agent-thread-participant list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a agentThreadParticipant

```bash
csdk agent-thread-participant create --agentId <UUID> --databaseId <UUID> --ownerId <UUID> --threadId <UUID> --visibility <String>
```

### Get a agentThreadParticipant by id

```bash
csdk agent-thread-participant get --id <value>
```
