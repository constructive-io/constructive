# signInSmsOtp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signInSmsOtp

## Usage

```typescript
const { mutate } = useSignInSmsOtpMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { code: '<String>', credentialKind: '<String>', deviceToken: '<String>', phone: '<String>', rememberMe: '<Boolean>' } });
```

## Examples

### Use useSignInSmsOtpMutation

```typescript
const { mutate, isPending } = useSignInSmsOtpMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { code: '<String>', credentialKind: '<String>', deviceToken: '<String>', phone: '<String>', rememberMe: '<Boolean>' } });
```
