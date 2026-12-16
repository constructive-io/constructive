# databaseStartExecution

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseStartExecution mutation

## Usage

```typescript
db.mutation.databaseStartExecution({ input: '<DatabaseStartExecutionInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run databaseStartExecution

```typescript
const result = await db.mutation.databaseStartExecution({ input: '<DatabaseStartExecutionInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```
