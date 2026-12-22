# orgAgentTask

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentTask records via csdk CLI

## Usage

```bash
csdk org-agent-task list
csdk org-agent-task list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-task list --limit 10 --after <cursor>
csdk org-agent-task find-first --where.<field>.<op> <value>
csdk org-agent-task get --id <UUID>
csdk org-agent-task create --description <String> --entityId <UUID> --planId <UUID> --visibility <String> [--actorId <UUID>] [--approvalFeedback <String>] [--approvalStatus <String>] [--approvedAt <Datetime>] [--approvedBy <UUID>] [--error <String>] [--orderIndex <Int>] [--requiresApproval <Boolean>] [--source <String>] [--status <String>]
csdk org-agent-task update --id <UUID> [--actorId <UUID>] [--approvalFeedback <String>] [--approvalStatus <String>] [--approvedAt <Datetime>] [--approvedBy <UUID>] [--description <String>] [--entityId <UUID>] [--error <String>] [--orderIndex <Int>] [--planId <UUID>] [--requiresApproval <Boolean>] [--source <String>] [--status <String>] [--visibility <String>]
csdk org-agent-task delete --id <UUID>
```

## Examples

### List orgAgentTask records

```bash
csdk org-agent-task list
```

### List orgAgentTask records with pagination

```bash
csdk org-agent-task list --limit 10 --offset 0
```

### List orgAgentTask records with cursor pagination

```bash
csdk org-agent-task list --limit 10 --after <cursor>
```

### Find first matching orgAgentTask

```bash
csdk org-agent-task find-first --where.id.equalTo <value>
```

### List orgAgentTask records with field selection

```bash
csdk org-agent-task list --select id,id
```

### List orgAgentTask records with filtering and ordering

```bash
csdk org-agent-task list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentTask

```bash
csdk org-agent-task create --description <String> --entityId <UUID> --planId <UUID> --visibility <String> [--actorId <UUID>] [--approvalFeedback <String>] [--approvalStatus <String>] [--approvedAt <Datetime>] [--approvedBy <UUID>] [--error <String>] [--orderIndex <Int>] [--requiresApproval <Boolean>] [--source <String>] [--status <String>]
```

### Get a orgAgentTask by id

```bash
csdk org-agent-task get --id <value>
```
