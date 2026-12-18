# startExecution

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the startExecution mutation

## Usage

```typescript
db.mutation.startExecution({ input: '<StartExecutionInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run startExecution

```typescript
const result = await db.mutation.startExecution({ input: '<StartExecutionInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```
