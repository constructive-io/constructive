# verifyPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the verifyPassword mutation

## Usage

```typescript
db.mutation.verifyPassword({ input: { password: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run verifyPassword

```typescript
const result = await db.mutation.verifyPassword({ input: { password: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
