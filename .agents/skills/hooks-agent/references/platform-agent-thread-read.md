# platformAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
usePlatformAgentThreadReadsQuery({ selection: { fields: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
usePlatformAgentThreadReadQuery({ id: '<UUID>', selection: { fields: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
useCreatePlatformAgentThreadReadMutation({ selection: { fields: { id: true } } })
useUpdatePlatformAgentThreadReadMutation({ selection: { fields: { id: true } } })
useDeletePlatformAgentThreadReadMutation({})
```

## Examples

### List all platformAgentThreadReads

```typescript
const { data, isLoading } = usePlatformAgentThreadReadsQuery({
  selection: { fields: { actorId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});
```

### Create a platformAgentThreadRead

```typescript
const { mutate } = useCreatePlatformAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```
