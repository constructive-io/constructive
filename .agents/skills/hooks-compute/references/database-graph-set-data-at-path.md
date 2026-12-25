# databaseGraphSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseGraphSetDataAtPath

## Usage

```typescript
const { mutate } = useDatabaseGraphSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```

## Examples

### Use useDatabaseGraphSetDataAtPathMutation

```typescript
const { mutate, isPending } = useDatabaseGraphSetDataAtPathMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } });
```
