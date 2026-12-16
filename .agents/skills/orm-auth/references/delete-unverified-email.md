# deleteUnverifiedEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the deleteUnverifiedEmail mutation

## Usage

```typescript
db.mutation.deleteUnverifiedEmail({ input: { emailId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run deleteUnverifiedEmail

```typescript
const result = await db.mutation.deleteUnverifiedEmail({ input: { emailId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
