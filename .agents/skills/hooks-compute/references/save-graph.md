# saveGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for saveGraph

## Usage

```typescript
const { mutate } = useSaveGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { graphId: '<UUID>', message: '<String>', rootHash: '<UUID>' } });
```

## Examples

### Use useSaveGraphMutation

```typescript
const { mutate, isPending } = useSaveGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { graphId: '<UUID>', message: '<String>', rootHash: '<UUID>' } });
```
