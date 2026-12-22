# orgAgentRunWorkspace

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgAgentRunWorkspace records via csdk CLI

## Usage

```bash
csdk org-agent-run-workspace list
csdk org-agent-run-workspace list --where.<field>.<op> <value> --orderBy <values>
csdk org-agent-run-workspace list --limit 10 --after <cursor>
csdk org-agent-run-workspace find-first --where.<field>.<op> <value>
csdk org-agent-run-workspace get --id <UUID>
csdk org-agent-run-workspace create --actorId <UUID> --baseBranch <String> --branch <String> --entityId <UUID> --provider <String> --repo <String> --runId <UUID> --visibility <String> [--artifacts <JSON>] [--baseCommit <String>] [--clonedAt <Datetime>] [--headCommit <String>] [--lastUsedAt <Datetime>] [--ordinal <Int>] [--publication <String>] [--state <String>]
csdk org-agent-run-workspace update --id <UUID> [--actorId <UUID>] [--artifacts <JSON>] [--baseBranch <String>] [--baseCommit <String>] [--branch <String>] [--clonedAt <Datetime>] [--entityId <UUID>] [--headCommit <String>] [--lastUsedAt <Datetime>] [--ordinal <Int>] [--provider <String>] [--publication <String>] [--repo <String>] [--runId <UUID>] [--state <String>] [--visibility <String>]
csdk org-agent-run-workspace delete --id <UUID>
```

## Examples

### List orgAgentRunWorkspace records

```bash
csdk org-agent-run-workspace list
```

### List orgAgentRunWorkspace records with pagination

```bash
csdk org-agent-run-workspace list --limit 10 --offset 0
```

### List orgAgentRunWorkspace records with cursor pagination

```bash
csdk org-agent-run-workspace list --limit 10 --after <cursor>
```

### Find first matching orgAgentRunWorkspace

```bash
csdk org-agent-run-workspace find-first --where.id.equalTo <value>
```

### List orgAgentRunWorkspace records with field selection

```bash
csdk org-agent-run-workspace list --select id,id
```

### List orgAgentRunWorkspace records with filtering and ordering

```bash
csdk org-agent-run-workspace list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgAgentRunWorkspace

```bash
csdk org-agent-run-workspace create --actorId <UUID> --baseBranch <String> --branch <String> --entityId <UUID> --provider <String> --repo <String> --runId <UUID> --visibility <String> [--artifacts <JSON>] [--baseCommit <String>] [--clonedAt <Datetime>] [--headCommit <String>] [--lastUsedAt <Datetime>] [--ordinal <Int>] [--publication <String>] [--state <String>]
```

### Get a orgAgentRunWorkspace by id

```bash
csdk org-agent-run-workspace get --id <value>
```
