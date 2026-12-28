# infraInitEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for infraInitEmptyRepo

## Usage

```typescript
const { mutate } = useInfraInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useInfraInitEmptyRepoMutation

```typescript
const { mutate, isPending } = useInfraInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```
