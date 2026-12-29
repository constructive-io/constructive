# rejectDatabaseTransfer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for rejectDatabaseTransfer

## Usage

```typescript
const { mutate } = useRejectDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { transferId: '<UUID>' } });
```

## Examples

### Use useRejectDatabaseTransferMutation

```typescript
const { mutate, isPending } = useRejectDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { transferId: '<UUID>' } });
```
