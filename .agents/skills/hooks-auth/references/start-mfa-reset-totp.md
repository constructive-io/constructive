# startMfaResetTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for startMfaResetTotp

## Usage

```typescript
const { mutate } = useStartMfaResetTotpMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { resetSessionToken: '<String>' } });
```

## Examples

### Use useStartMfaResetTotpMutation

```typescript
const { mutate, isPending } = useStartMfaResetTotpMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { resetSessionToken: '<String>' } });
```
