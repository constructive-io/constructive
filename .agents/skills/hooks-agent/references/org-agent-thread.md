# orgAgentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Top-level AI/LLM conversation thread

## Usage

```typescript
useOrgAgentThreadsQuery({ selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } } })
useOrgAgentThreadQuery({ id: '<UUID>', selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } } })
useCreateOrgAgentThreadMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentThreadMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentThreadMutation({})
```

## Examples

### List all orgAgentThreads

```typescript
const { data, isLoading } = useOrgAgentThreadsQuery({
  selection: { fields: { agentId: true, archivedAt: true, createdAt: true, entityId: true, id: true, isArchived: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});
```

### Create a orgAgentThread

```typescript
const { mutate } = useCreateOrgAgentThreadMutation({
  selection: { fields: { id: true } },
});
mutate({ agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' });
```
