# verifyPhone

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the verifyPhone mutation

## Usage

```typescript
db.mutation.verifyPhone({ input: { code: '<String>', phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run verifyPhone

```typescript
const result = await db.mutation.verifyPhone({ input: { code: '<String>', phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
