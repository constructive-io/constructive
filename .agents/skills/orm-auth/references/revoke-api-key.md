# revokeApiKey

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the revokeApiKey mutation

## Usage

```typescript
db.mutation.revokeApiKey({ input: { keyId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run revokeApiKey

```typescript
const result = await db.mutation.revokeApiKey({ input: { keyId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
