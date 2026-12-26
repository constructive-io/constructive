# addNode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for addNode

## Usage

```typescript
const { mutate } = useAddNodeMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<AddNodeInput>' });
```

## Examples

### Use useAddNodeMutation

```typescript
const { mutate, isPending } = useAddNodeMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<AddNodeInput>' });
```
