# infraSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for infraSetManyAndCommit

## Usage

```typescript
const { mutate } = useInfraSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useInfraSetManyAndCommitMutation

```typescript
const { mutate, isPending } = useInfraSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```
