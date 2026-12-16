# sendVerificationEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sendVerificationEmail mutation

## Usage

```typescript
db.mutation.sendVerificationEmail({ input: { email: '<Email>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run sendVerificationEmail

```typescript
const result = await db.mutation.sendVerificationEmail({ input: { email: '<Email>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
