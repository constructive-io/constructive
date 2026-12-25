# verifyTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for verifyTotp

## Usage

```typescript
const { mutate } = useVerifyTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { totpValue: '<String>' } });
```

## Examples

### Use useVerifyTotpMutation

```typescript
const { mutate, isPending } = useVerifyTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { totpValue: '<String>' } });
```
