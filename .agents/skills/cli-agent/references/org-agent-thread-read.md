# orgAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentThreadRead records via csdk CLI

## Usage

```bash
csdk org-agent-thread-read list
csdk org-agent-thread-read list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-thread-read list --limit 10 --after <cursor>
csdk org-agent-thread-read find-first --where.<field>.<op> <value>
csdk org-agent-thread-read get --id <UUID>
csdk org-agent-thread-read create --actorId <UUID> --entityId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
csdk org-agent-thread-read update --id <UUID> [--actorId <UUID>] [--entityId <UUID>] [--seenAt <Datetime>] [--threadId <UUID>] [--visibility <String>]
csdk org-agent-thread-read delete --id <UUID>
```

## Examples

### List orgAgentThreadRead records

```bash
csdk org-agent-thread-read list
```

### List orgAgentThreadRead records with pagination

```bash
csdk org-agent-thread-read list --limit 10 --offset 0
```

### List orgAgentThreadRead records with cursor pagination

```bash
csdk org-agent-thread-read list --limit 10 --after <cursor>
```

### Find first matching orgAgentThreadRead

```bash
csdk org-agent-thread-read find-first --where.id.equalTo <value>
```

### List orgAgentThreadRead records with field selection

```bash
csdk org-agent-thread-read list --select id,id
```

### List orgAgentThreadRead records with filtering and ordering

```bash
csdk org-agent-thread-read list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentThreadRead

```bash
csdk org-agent-thread-read create --actorId <UUID> --entityId <UUID> --seenAt <Datetime> --threadId <UUID> --visibility <String>
```

### Get a orgAgentThreadRead by id

```bash
csdk org-agent-thread-read get --id <value>
```
