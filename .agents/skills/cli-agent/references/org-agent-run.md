# orgAgentRun

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentRun records via csdk CLI

## Usage

```bash
csdk org-agent-run list
csdk org-agent-run list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-run list --limit 10 --after <cursor>
csdk org-agent-run find-first --where.<field>.<op> <value>
csdk org-agent-run get --id <UUID>
csdk org-agent-run create --entityId <UUID> --threadId <UUID> --visibility <String> [--actorId <UUID>] [--artifacts <JSON>] [--attempt <Int>] [--baseCommit <String>] [--branch <String>] [--deadlineAt <Datetime>] [--error <String>] [--executionId <UUID>] [--finishedAt <Datetime>] [--headCommit <String>] [--lastEventSeq <Int>] [--parentRunId <UUID>] [--placement <String>] [--principalId <UUID>] [--repoUrl <String>] [--startedAt <Datetime>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--tokenUsage <JSON>] [--totalCost <BigFloat>]
csdk org-agent-run update --id <UUID> [--actorId <UUID>] [--artifacts <JSON>] [--attempt <Int>] [--baseCommit <String>] [--branch <String>] [--deadlineAt <Datetime>] [--entityId <UUID>] [--error <String>] [--executionId <UUID>] [--finishedAt <Datetime>] [--headCommit <String>] [--lastEventSeq <Int>] [--parentRunId <UUID>] [--placement <String>] [--principalId <UUID>] [--repoUrl <String>] [--startedAt <Datetime>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--threadId <UUID>] [--tokenUsage <JSON>] [--totalCost <BigFloat>] [--visibility <String>]
csdk org-agent-run delete --id <UUID>
```

## Examples

### List orgAgentRun records

```bash
csdk org-agent-run list
```

### List orgAgentRun records with pagination

```bash
csdk org-agent-run list --limit 10 --offset 0
```

### List orgAgentRun records with cursor pagination

```bash
csdk org-agent-run list --limit 10 --after <cursor>
```

### Find first matching orgAgentRun

```bash
csdk org-agent-run find-first --where.id.equalTo <value>
```

### List orgAgentRun records with field selection

```bash
csdk org-agent-run list --select id,id
```

### List orgAgentRun records with filtering and ordering

```bash
csdk org-agent-run list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentRun

```bash
csdk org-agent-run create --entityId <UUID> --threadId <UUID> --visibility <String> [--actorId <UUID>] [--artifacts <JSON>] [--attempt <Int>] [--baseCommit <String>] [--branch <String>] [--deadlineAt <Datetime>] [--error <String>] [--executionId <UUID>] [--finishedAt <Datetime>] [--headCommit <String>] [--lastEventSeq <Int>] [--parentRunId <UUID>] [--placement <String>] [--principalId <UUID>] [--repoUrl <String>] [--startedAt <Datetime>] [--status <String>] [--statusChangedAt <Datetime>] [--statusNote <String>] [--statusReason <String>] [--tokenUsage <JSON>] [--totalCost <BigFloat>]
```

### Get a orgAgentRun by id

```bash
csdk org-agent-run get --id <value>
```
