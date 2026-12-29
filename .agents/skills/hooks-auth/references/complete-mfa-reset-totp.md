# completeMfaResetTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for completeMfaResetTotp

## Usage

```typescript
const { mutate } = useCompleteMfaResetTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { resetSessionToken: '<String>', totpValue: '<String>' } });
```

## Examples

### Use useCompleteMfaResetTotpMutation

```typescript
const { mutate, isPending } = useCompleteMfaResetTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { resetSessionToken: '<String>', totpValue: '<String>' } });
```
