# orgAgentRunWorkspace

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

One repository an agent run works in: its remote, branch, commits and how the work is published

## Usage

```typescript
useOrgAgentRunWorkspacesQuery({ selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } } })
useOrgAgentRunWorkspaceQuery({ id: '<UUID>', selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentRunWorkspaceMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentRunWorkspaceMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentRunWorkspaceMutation({})
```

## Examples

### List all orgAgentRunWorkspaces

```typescript
const { data, isLoading } = useOrgAgentRunWorkspacesQuery({
  selection: { fields: { actorId: true, artifacts: true, baseBranch: true, baseCommit: true, branch: true, clonedAt: true, createdAt: true, entityId: true, headCommit: true, id: true, lastUsedAt: true, ordinal: true, provider: true, publication: true, repo: true, runId: true, state: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentRunWorkspace

```typescript
const { mutate } = useCreateOrgAgentRunWorkspaceMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', entityId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', runId: '<UUID>', state: '<String>', visibility: '<String>' });
```
