# platformAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformAgentThreadRead records via csdk CLI

## Usage

```bash
csdk platform-agent-thread-read list
csdk platform-agent-thread-read list --where.<field>.<op> <value> --orderBy <values>
csdk platform-agent-thread-read list --limit 10 --after <cursor>
csdk platform-agent-thread-read find-first --where.<field>.<op> <value>
csdk platform-agent-thread-read get --id <UUID>
csdk platform-agent-thread-read create --actorId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
csdk platform-agent-thread-read update --id <UUID> [--actorId <UUID>] [--seenAt <Datetime>] [--threadId <UUID>] [--visibility <String>]
csdk platform-agent-thread-read delete --id <UUID>
```

## Examples

### List platformAgentThreadRead records

```bash
csdk platform-agent-thread-read list
```

### List platformAgentThreadRead records with pagination

```bash
csdk platform-agent-thread-read list --limit 10 --offset 0
```

### List platformAgentThreadRead records with cursor pagination

```bash
csdk platform-agent-thread-read list --limit 10 --after <cursor>
```

### Find first matching platformAgentThreadRead

```bash
csdk platform-agent-thread-read find-first --where.id.equalTo <value>
```

### List platformAgentThreadRead records with field selection

```bash
csdk platform-agent-thread-read list --select id,id
```

### List platformAgentThreadRead records with filtering and ordering

```bash
csdk platform-agent-thread-read list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a platformAgentThreadRead

```bash
csdk platform-agent-thread-read create --actorId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
```

### Get a platformAgentThreadRead by id

```bash
csdk platform-agent-thread-read get --id <value>
```
