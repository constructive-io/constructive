# platformInfraSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInfraSetDataAtPath

## Usage

```typescript
const { mutate } = usePlatformInfraSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```

## Examples

### Use usePlatformInfraSetDataAtPathMutation

```typescript
const { mutate, isPending } = usePlatformInfraSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```
