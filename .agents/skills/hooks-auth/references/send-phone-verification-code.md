# sendPhoneVerificationCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sendPhoneVerificationCode

## Usage

```typescript
const { mutate } = useSendPhoneVerificationCodeMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { phone: '<String>' } });
```

## Examples

### Use useSendPhoneVerificationCodeMutation

```typescript
const { mutate, isPending } = useSendPhoneVerificationCodeMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { phone: '<String>' } });
```
