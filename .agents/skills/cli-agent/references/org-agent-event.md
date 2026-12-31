# orgAgentEvent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentEvent records via csdk CLI

## Usage

```bash
csdk org-agent-event list
csdk org-agent-event list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-event list --limit 10 --after <cursor>
csdk org-agent-event find-first --where.<field>.<op> <value>
csdk org-agent-event get --id <UUID>
csdk org-agent-event create --actorId <UUID> --entityId <UUID> --entry <JSON> --recordedAt <Datetime> --runId <UUID> --seq <Int> --transcriptVersion <Int> --visibility <String> [--appendKey <String>] [--transcriptFormat <String>]
csdk org-agent-event update --id <UUID> [--actorId <UUID>] [--appendKey <String>] [--entityId <UUID>] [--entry <JSON>] [--recordedAt <Datetime>] [--runId <UUID>] [--seq <Int>] [--transcriptFormat <String>] [--transcriptVersion <Int>] [--visibility <String>]
csdk org-agent-event delete --id <UUID>
```

## Examples

### List orgAgentEvent records

```bash
csdk org-agent-event list
```

### List orgAgentEvent records with pagination

```bash
csdk org-agent-event list --limit 10 --offset 0
```

### List orgAgentEvent records with cursor pagination

```bash
csdk org-agent-event list --limit 10 --after <cursor>
```

### Find first matching orgAgentEvent

```bash
csdk org-agent-event find-first --where.id.equalTo <value>
```

### List orgAgentEvent records with field selection

```bash
csdk org-agent-event list --select id,id
```

### List orgAgentEvent records with filtering and ordering

```bash
csdk org-agent-event list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentEvent

```bash
csdk org-agent-event create --actorId <UUID> --entityId <UUID> --entry <JSON> --recordedAt <Datetime> --runId <UUID> --seq <Int> --transcriptVersion <Int> --visibility <String> [--appendKey <String>] [--transcriptFormat <String>]
```

### Get a orgAgentEvent by id

```bash
csdk org-agent-event get --id <value>
```
