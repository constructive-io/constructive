# databaseGraphSetManyAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseGraphSetManyAndCommit

## Usage

```typescript
const { mutate } = useDatabaseGraphSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```

## Examples

### Use useDatabaseGraphSetManyAndCommitMutation

```typescript
const { mutate, isPending } = useDatabaseGraphSetManyAndCommitMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entries: '<JSON>', message: '<String>', refname: '<String>', sId: '<UUID>', storeId: '<UUID>' } });
```
