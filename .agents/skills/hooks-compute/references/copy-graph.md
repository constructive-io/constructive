# copyGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for copyGraph

## Usage

```typescript
const { mutate } = useCopyGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { graphId: '<UUID>', name: '<String>', scopeId: '<UUID>' } });
```

## Examples

### Use useCopyGraphMutation

```typescript
const { mutate, isPending } = useCopyGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { graphId: '<UUID>', name: '<String>', scopeId: '<UUID>' } });
```
