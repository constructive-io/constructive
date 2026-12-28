# agentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Top-level AI/LLM conversation thread

## Usage

```typescript
useAgentThreadsQuery({ selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } } })
useAgentThreadQuery({ id: '<UUID>', selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } } })
useCreateAgentThreadMutation({ selection: { fields: { id: true } } })
useUpdateAgentThreadMutation({ selection: { fields: { id: true } } })
useDeleteAgentThreadMutation({})
```

## Examples

### List all agentThreads

```typescript
const { data, isLoading } = useAgentThreadsQuery({
  selection: { fields: { agentId: true, agentMode: true, archivedAt: true, createdAt: true, databaseId: true, id: true, isArchived: true, machineId: true, maxHandoffs: true, mode: true, model: true, ownerId: true, parentThreadId: true, permissionMode: true, promptTemplateId: true, refs: true, status: true, statusChangedAt: true, statusNote: true, statusReason: true, systemPrompt: true, tags: true, thinkingLevel: true, title: true, updatedAt: true, visibility: true } },
});
```

### Create a agentThread

```typescript
const { mutate } = useCreateAgentThreadMutation({
  selection: { fields: { id: true } },
});
mutate({ agentId: '<UUID>', agentMode: '<String>', archivedAt: '<Datetime>', databaseId: '<UUID>', isArchived: '<Boolean>', machineId: '<UUID>', maxHandoffs: '<Int>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' });
```
