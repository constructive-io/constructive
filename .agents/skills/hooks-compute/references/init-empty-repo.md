# initEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for initEmptyRepo

## Usage

```typescript
const { mutate } = useInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useInitEmptyRepoMutation

```typescript
const { mutate, isPending } = useInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```
