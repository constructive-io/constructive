# disconnectAccount

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the disconnectAccount mutation

## Usage

```typescript
db.mutation.disconnectAccount({ input: { accountId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run disconnectAccount

```typescript
const result = await db.mutation.disconnectAccount({ input: { accountId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
