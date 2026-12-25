# sendSmsOtp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for sendSmsOtp

## Usage

```typescript
const { mutate } = useSendSmsOtpMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { phone: '<String>' } });
```

## Examples

### Use useSendSmsOtpMutation

```typescript
const { mutate, isPending } = useSendSmsOtpMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { phone: '<String>' } });
```
