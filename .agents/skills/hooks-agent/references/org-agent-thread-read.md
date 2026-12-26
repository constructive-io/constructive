# orgAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
useOrgAgentThreadReadsQuery({ selection: { fields: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
useOrgAgentThreadReadQuery({ id: '<UUID>', selection: { fields: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } } })
useCreateOrgAgentThreadReadMutation({ selection: { fields: { id: true } } })
useUpdateOrgAgentThreadReadMutation({ selection: { fields: { id: true } } })
useDeleteOrgAgentThreadReadMutation({})
```

## Examples

### List all orgAgentThreadReads

```typescript
const { data, isLoading } = useOrgAgentThreadReadsQuery({
  selection: { fields: { actorId: true, entityId: true, id: true, seenAt: true, threadId: true, visibility: true } },
});
```

### Create a orgAgentThreadRead

```typescript
const { mutate } = useCreateOrgAgentThreadReadMutation({
  selection: { fields: { id: true } },
});
mutate({ actorId: '<UUID>', entityId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' });
```
