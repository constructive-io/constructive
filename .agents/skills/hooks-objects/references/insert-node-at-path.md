# insertNodeAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for insertNodeAtPath

## Usage

```typescript
const { mutate } = useInsertNodeAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<InsertNodeAtPathInput>' });
```

## Examples

### Use useInsertNodeAtPathMutation

```typescript
const { mutate, isPending } = useInsertNodeAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<InsertNodeAtPathInput>' });
```
