# databaseCopyGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseCopyGraph

## Usage

```typescript
const { mutate } = useDatabaseCopyGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { databaseId: '<UUID>', graphId: '<UUID>', name: '<String>' } });
```

## Examples

### Use useDatabaseCopyGraphMutation

```typescript
const { mutate, isPending } = useDatabaseCopyGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { databaseId: '<UUID>', graphId: '<UUID>', name: '<String>' } });
```
