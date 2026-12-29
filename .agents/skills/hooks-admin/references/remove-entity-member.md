# removeEntityMember

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for removeEntityMember

## Usage

```typescript
const { mutate } = useRemoveEntityMemberMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } });
```

## Examples

### Use useRemoveEntityMemberMutation

```typescript
const { mutate, isPending } = useRemoveEntityMemberMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } });
```
