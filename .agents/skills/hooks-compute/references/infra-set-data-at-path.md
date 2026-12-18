# infraSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for infraSetDataAtPath

## Usage

```typescript
const { mutate } = useInfraSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```

## Examples

### Use useInfraSetDataAtPathMutation

```typescript
const { mutate, isPending } = useInfraSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```
