# disableTotp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for disableTotp

## Usage

```typescript
const { mutate } = useDisableTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { totpValue: '<String>' } });
```

## Examples

### Use useDisableTotpMutation

```typescript
const { mutate, isPending } = useDisableTotpMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { totpValue: '<String>' } });
```
