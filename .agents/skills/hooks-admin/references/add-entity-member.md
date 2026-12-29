# addEntityMember

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for addEntityMember

## Usage

```typescript
const { mutate } = useAddEntityMemberMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } });
```

## Examples

### Use useAddEntityMemberMutation

```typescript
const { mutate, isPending } = useAddEntityMemberMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } });
```
