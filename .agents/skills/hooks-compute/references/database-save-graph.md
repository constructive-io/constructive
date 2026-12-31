# databaseSaveGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseSaveGraph

## Usage

```typescript
const { mutate } = useDatabaseSaveGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { graphId: '<UUID>', message: '<String>', rootHash: '<UUID>' } });
```

## Examples

### Use useDatabaseSaveGraphMutation

```typescript
const { mutate, isPending } = useDatabaseSaveGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { graphId: '<UUID>', message: '<String>', rootHash: '<UUID>' } });
```
