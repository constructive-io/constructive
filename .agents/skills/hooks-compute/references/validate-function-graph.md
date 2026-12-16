# validateFunctionGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for validateFunctionGraph

## Usage

```typescript
const { mutate } = useValidateFunctionGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { graphId: '<UUID>', subnet: '<Boolean>' } });
```

## Examples

### Use useValidateFunctionGraphMutation

```typescript
const { mutate, isPending } = useValidateFunctionGraphMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { graphId: '<UUID>', subnet: '<Boolean>' } });
```
