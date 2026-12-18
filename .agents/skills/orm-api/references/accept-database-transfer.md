# acceptDatabaseTransfer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the acceptDatabaseTransfer mutation

## Usage

```typescript
db.mutation.acceptDatabaseTransfer({ input: { transferId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run acceptDatabaseTransfer

```typescript
const result = await db.mutation.acceptDatabaseTransfer({ input: { transferId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
