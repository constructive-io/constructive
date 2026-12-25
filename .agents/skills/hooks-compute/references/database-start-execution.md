# databaseStartExecution

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseStartExecution

## Usage

```typescript
const { mutate } = useDatabaseStartExecutionMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<DatabaseStartExecutionInput>' });
```

## Examples

### Use useDatabaseStartExecutionMutation

```typescript
const { mutate, isPending } = useDatabaseStartExecutionMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<DatabaseStartExecutionInput>' });
```
