# setFieldOrder

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setFieldOrder

## Usage

```typescript
const { mutate } = useSetFieldOrderMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { fieldIds: '<UUID>' } });
```

## Examples

### Use useSetFieldOrderMutation

```typescript
const { mutate, isPending } = useSetFieldOrderMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { fieldIds: '<UUID>' } });
```
