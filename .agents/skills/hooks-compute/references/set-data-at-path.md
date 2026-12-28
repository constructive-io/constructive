# setDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setDataAtPath

## Usage

```typescript
const { mutate } = useSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```

## Examples

### Use useSetDataAtPathMutation

```typescript
const { mutate, isPending } = useSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```
