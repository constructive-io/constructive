# sendSmsOtp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sendSmsOtp mutation

## Usage

```typescript
db.mutation.sendSmsOtp({ input: { phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run sendSmsOtp

```typescript
const result = await db.mutation.sendSmsOtp({ input: { phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
