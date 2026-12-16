# databaseValidateFunctionGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseValidateFunctionGraph

## Usage

```typescript
const { mutate } = useDatabaseValidateFunctionGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { graphId: '<UUID>' } });
```

## Examples

### Use useDatabaseValidateFunctionGraphMutation

```typescript
const { mutate, isPending } = useDatabaseValidateFunctionGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { graphId: '<UUID>' } });
```
