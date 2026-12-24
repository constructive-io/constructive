# orgAgentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Top-level AI/LLM conversation thread

## Usage

```typescript
useOrgAgentThreadsQuery({ selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } } })
useOrgAgentThreadQuery({ id: '<UUID>', selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentThreadMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentThreadMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentThreadMutation({})
```

## Examples

### List all orgAgentThreads

```typescript
const { data, isLoading } = useOrgAgentThreadsQuery({
  selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentThread

```typescript
const { mutate } = useCreateOrgAgentThreadMutation({
  selection: { fields: { id: true } },
});
mutate({ agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', promptTemplateId: '<UUID>', status: '<String>', systemPrompt: '<String>', tags: '<String>', title: '<String>', visibility: '<String>' });
```
