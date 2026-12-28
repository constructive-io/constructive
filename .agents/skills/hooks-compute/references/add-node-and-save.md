# addNodeAndSave

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for addNodeAndSave

## Usage

```typescript
const { mutate } = useAddNodeAndSaveMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<AddNodeAndSaveInput>' });
```

## Examples

### Use useAddNodeAndSaveMutation

```typescript
const { mutate, isPending } = useAddNodeAndSaveMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<AddNodeAndSaveInput>' });
```
