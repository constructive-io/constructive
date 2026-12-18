# checkPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the checkPassword mutation

## Usage

```typescript
db.mutation.checkPassword({ input: { password: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run checkPassword

```typescript
const result = await db.mutation.checkPassword({ input: { password: '<String>' } }, { select: { clientMutationId: true } }).execute();
```
