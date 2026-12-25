# exchangeNativeHandoff

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for exchangeNativeHandoff

## Usage

```typescript
const { mutate } = useExchangeNativeHandoffMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { code: '<String>', codeVerifier: '<String>', credentialKind: '<String>' } });
```

## Examples

### Use useExchangeNativeHandoffMutation

```typescript
const { mutate, isPending } = useExchangeNativeHandoffMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { code: '<String>', codeVerifier: '<String>', credentialKind: '<String>' } });
```
