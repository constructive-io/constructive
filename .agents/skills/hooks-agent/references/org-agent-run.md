# orgAgentRun

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

One supervised agent run of a thread: its placement, workspace, cursor and artifacts

## Usage

```typescript
useOrgAgentRunsQuery({ selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } } })
useOrgAgentRunQuery({ id: '<UUID>', selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentRunMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentRunMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentRunMutation({})
```

## Examples

### List all orgAgentRuns

```typescript
const { data, isLoading } = useOrgAgentRunsQuery({
  selection: { fields: { actorId: true, artifacts: true, attempt: true, baseCommit: true, branch: true, createdAt: true, deadlineAt: true, entityId: true, error: true, executionId: true, finishedAt: true, headCommit: true, id: true, lastEventSeq: true, parentRunId: true, placement: true, principalId: true, repoUrl: true, startedAt: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, threadId: true, tokenUsage: true, totalCost: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentRun

```typescript
const { mutate } = useCreateOrgAgentRunMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' });
```
