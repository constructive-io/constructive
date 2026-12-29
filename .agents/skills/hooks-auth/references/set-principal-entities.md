# setPrincipalEntities

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setPrincipalEntities

## Usage

```typescript
const { mutate } = useSetPrincipalEntitiesMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { entityIds: '<UUID>', principalId: '<UUID>' } });
```

## Examples

### Use useSetPrincipalEntitiesMutation

```typescript
const { mutate, isPending } = useSetPrincipalEntitiesMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { entityIds: '<UUID>', principalId: '<UUID>' } });
```
