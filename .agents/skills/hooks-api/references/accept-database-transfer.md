# acceptDatabaseTransfer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for acceptDatabaseTransfer

## Usage

```typescript
const { mutate } = useAcceptDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { transferId: '<UUID>' } });
```

## Examples

### Use useAcceptDatabaseTransferMutation

```typescript
const { mutate, isPending } = useAcceptDatabaseTransferMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { transferId: '<UUID>' } });
```
