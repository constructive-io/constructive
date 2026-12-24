# agentThreadParticipant

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent that takes part in a thread besides the thread's own assistant

## Usage

```typescript
useAgentThreadParticipantsQuery({ selection: { fields: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } } })
useAgentThreadParticipantQuery({ id: '<UUID>', selection: { fields: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } } })
useCreateAgentThreadParticipantMutation({ selection: { fields: { id: true } } })
useUpdateAgentThreadParticipantMutation({ selection: { fields: { id: true } } })
useDeleteAgentThreadParticipantMutation({})
```

## Examples

### List all agentThreadParticipants

```typescript
const { data, isLoading } = useAgentThreadParticipantsQuery({
  selection: { fields: { agentId: true, createdAt: true, databaseId: true, id: true, ownerId: true, threadId: true, updatedAt: true, visibility: true } },
});
```

### Create a agentThreadParticipant

```typescript
const { mutate } = useCreateAgentThreadParticipantMutation({
  selection: { fields: { id: true } },
});
mutate({ agentId: '<UUID>', databaseId: '<UUID>', ownerId: '<UUID>', threadId: '<UUID>', visibility: '<String>' });
```
