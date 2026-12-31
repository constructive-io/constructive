# orgAgentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentThread records via csdk CLI

## Usage

```bash
csdk org-agent-thread list
csdk org-agent-thread list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-thread list --limit 10 --after <cursor>
csdk org-agent-thread find-first --where.<field>.<op> <value>
csdk org-agent-thread get --id <UUID>
csdk org-agent-thread create --entityId <UUID> [--agentId <UUID>] [--archivedAt <Datetime>] [--isArchived <Boolean>] [--mode <String>] [--model <String>] [--ownerId <UUID>] [--parentThreadId <UUID>] [--permissionMode <String>] [--promptTemplateId <UUID>] [--refs <JSON>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--systemPrompt <String>] [--tags <String>] [--thinkingLevel <String>] [--title <String>] [--visibility <String>]
csdk org-agent-thread update --id <UUID> [--agentId <UUID>] [--archivedAt <Datetime>] [--entityId <UUID>] [--isArchived <Boolean>] [--mode <String>] [--model <String>] [--ownerId <UUID>] [--parentThreadId <UUID>] [--permissionMode <String>] [--promptTemplateId <UUID>] [--refs <JSON>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--systemPrompt <String>] [--tags <String>] [--thinkingLevel <String>] [--title <String>] [--visibility <String>]
csdk org-agent-thread delete --id <UUID>
```

## Examples

### List orgAgentThread records

```bash
csdk org-agent-thread list
```

### List orgAgentThread records with pagination

```bash
csdk org-agent-thread list --limit 10 --offset 0
```

### List orgAgentThread records with cursor pagination

```bash
csdk org-agent-thread list --limit 10 --after <cursor>
```

### Find first matching orgAgentThread

```bash
csdk org-agent-thread find-first --where.id.equalTo <value>
```

### List orgAgentThread records with field selection

```bash
csdk org-agent-thread list --select id,id
```

### List orgAgentThread records with filtering and ordering

```bash
csdk org-agent-thread list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentThread

```bash
csdk org-agent-thread create --entityId <UUID> [--agentId <UUID>] [--archivedAt <Datetime>] [--isArchived <Boolean>] [--mode <String>] [--model <String>] [--ownerId <UUID>] [--parentThreadId <UUID>] [--permissionMode <String>] [--promptTemplateId <UUID>] [--refs <JSON>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--systemPrompt <String>] [--tags <String>] [--thinkingLevel <String>] [--title <String>] [--visibility <String>]
```

### Get a orgAgentThread by id

```bash
csdk org-agent-thread get --id <value>
```
