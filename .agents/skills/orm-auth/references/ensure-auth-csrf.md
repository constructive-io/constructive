# ensureAuthCsrf

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the ensureAuthCsrf mutation

## Usage

```typescript
db.mutation.ensureAuthCsrf({ input: { existingToken: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run ensureAuthCsrf

```typescript
const result = await db.mutation.ensureAuthCsrf({ input: { existingToken: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
