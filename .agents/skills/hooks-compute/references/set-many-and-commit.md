# setManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setManyAndCommit

## Usage

```typescript
const { mutate } = useSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useSetManyAndCommitMutation

```typescript
const { mutate, isPending } = useSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```
