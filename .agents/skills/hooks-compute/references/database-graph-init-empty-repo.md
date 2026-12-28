# databaseGraphInitEmptyRepo

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseGraphInitEmptyRepo

## Usage

```typescript
const { mutate } = useDatabaseGraphInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useDatabaseGraphInitEmptyRepoMutation

```typescript
const { mutate, isPending } = useDatabaseGraphInitEmptyRepoMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { sId: '<UUID>', storeId: '<UUID>' } });
```
