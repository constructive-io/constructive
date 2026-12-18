# sendPhoneVerificationCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sendPhoneVerificationCode mutation

## Usage

```typescript
db.mutation.sendPhoneVerificationCode({ input: { phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run sendPhoneVerificationCode

```typescript
const result = await db.mutation.sendPhoneVerificationCode({ input: { phone: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```
