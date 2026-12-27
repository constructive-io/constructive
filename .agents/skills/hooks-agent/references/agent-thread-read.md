# agentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
useAgentThreadReadsQuery({ selection: { fields: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
useAgentThreadReadQuery({ id: '<UUID>', selection: { fields: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
useCreateAgentThreadReadMutation({ selection: { fields: { id: true } } })
useUpdateAgentThreadReadMutation({ selection: { fields: { id: true } } })
useDeleteAgentThreadReadMutation({})
```

## Examples

### List all agentThreadReads

```typescript
const { data, isLoading } = useAgentThreadReadsQuery({
  selection: { fields: { actorId: true, databaseId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});
```

### Create a agentThreadRead

```typescript
const { mutate } = useCreateAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', databaseId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```
