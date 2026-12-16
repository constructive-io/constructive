# revokeApiKey

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for revokeApiKey

## Usage

```typescript
const { mutate } = useRevokeApiKeyMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { keyId: '<UUID>' } });
```

## Examples

### Use useRevokeApiKeyMutation

```typescript
const { mutate, isPending } = useRevokeApiKeyMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { keyId: '<UUID>' } });
```
