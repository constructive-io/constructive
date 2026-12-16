# sendAccountDeletionEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sendAccountDeletionEmail mutation

## Usage

```typescript
db.mutation.sendAccountDeletionEmail({ input: '<SendAccountDeletionEmailInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run sendAccountDeletionEmail

```typescript
const result = await db.mutation.sendAccountDeletionEmail({ input: '<SendAccountDeletionEmailInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```
