# orgAgentMessage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentMessage records via csdk CLI

## Usage

```bash
csdk org-agent-message list
csdk org-agent-message list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-message list --limit 10 --after <cursor>
csdk org-agent-message find-first --where.<field>.<op> <value>
csdk org-agent-message get --id <UUID>
csdk org-agent-message create --authorRole <String> --entityId <UUID> --threadId <UUID> --visibility <String> [--actorId <UUID>] [--agentId <UUID>] [--attachments <Upload>] [--deliveredRunId <UUID>] [--kind <String>] [--model <String>] [--parts <JSON>]
csdk org-agent-message update --id <UUID> [--actorId <UUID>] [--agentId <UUID>] [--attachments <Upload>] [--authorRole <String>] [--deliveredRunId <UUID>] [--entityId <UUID>] [--kind <String>] [--model <String>] [--parts <JSON>] [--threadId <UUID>] [--visibility <String>]
csdk org-agent-message delete --id <UUID>
```

## Examples

### List orgAgentMessage records

```bash
csdk org-agent-message list
```

### List orgAgentMessage records with pagination

```bash
csdk org-agent-message list --limit 10 --offset 0
```

### List orgAgentMessage records with cursor pagination

```bash
csdk org-agent-message list --limit 10 --after <cursor>
```

### Find first matching orgAgentMessage

```bash
csdk org-agent-message find-first --where.id.equalTo <value>
```

### List orgAgentMessage records with field selection

```bash
csdk org-agent-message list --select id,id
```

### List orgAgentMessage records with filtering and ordering

```bash
csdk org-agent-message list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentMessage

```bash
csdk org-agent-message create --authorRole <String> --entityId <UUID> --threadId <UUID> --visibility <String> [--actorId <UUID>] [--agentId <UUID>] [--attachments <Upload>] [--deliveredRunId <UUID>] [--kind <String>] [--model <String>] [--parts <JSON>]
```

### Get a orgAgentMessage by id

```bash
csdk org-agent-message get --id <value>
```
