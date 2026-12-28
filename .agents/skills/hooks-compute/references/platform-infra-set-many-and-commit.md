# platformInfraSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInfraSetManyAndCommit

## Usage

```typescript
const { mutate } = usePlatformInfraSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use usePlatformInfraSetManyAndCommitMutation

```typescript
const { mutate, isPending } = usePlatformInfraSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```
