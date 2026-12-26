# startExecution

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for startExecution

## Usage

```typescript
const { mutate } = useStartExecutionMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<StartExecutionInput>' });
```

## Examples

### Use useStartExecutionMutation

```typescript
const { mutate, isPending } = useStartExecutionMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<StartExecutionInput>' });
```
