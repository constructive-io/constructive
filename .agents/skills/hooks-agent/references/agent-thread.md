# agentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Top-level AI/LLM conversation thread

## Usage

```typescript
useAgentThreadsQuery({ selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, projectId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } } })
useAgentThreadQuery({ id: '<UUID>', selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, projectId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } } })
useCreateAgentThreadMutation({ selection: { fields: { id: true } } })
useUpdateAgentThreadMutation({ selection: { fields: { id: true } } })
useDeleteAgentThreadMutation({})
```

## Examples

### List all agentThreads

```typescript
const { data, isLoading } = useAgentThreadsQuery({
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, mode: true, model: true, ownerId: true, parentThreadId: true, projectId: true, promptTemplateId: true, status: true, systemPrompt: true, tags: true, title: true, updatedAt: true, visibility: true } },
});
```

### Create a agentThread

```typescript
const { mutate } = useCreateAgentThreadMutation({
  selection: { fields: { id: true } },
});
mutate({ agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', databaseId: '<UUID>', isArchived: '<Boolean>', machineId: '<UUID>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', projectId: '<UUID>', promptTemplateId: '<UUID>', status: '<String>', systemPrompt: '<String>', tags: '<String>', title: '<String>', visibility: '<String>' });
```
