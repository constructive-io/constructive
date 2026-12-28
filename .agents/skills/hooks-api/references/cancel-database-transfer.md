# cancelDatabaseTransfer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for cancelDatabaseTransfer

## Usage

```typescript
const { mutate } = useCancelDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { transferId: '<UUID>' } });
```

## Examples

### Use useCancelDatabaseTransferMutation

```typescript
const { mutate, isPending } = useCancelDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { transferId: '<UUID>' } });
```
