# revokeOrgApiKey

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for revokeOrgApiKey

## Usage

```typescript
const { mutate } = useRevokeOrgApiKeyMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { keyId: '<UUID>', orgId: '<UUID>' } });
```

## Examples

### Use useRevokeOrgApiKeyMutation

```typescript
const { mutate, isPending } = useRevokeOrgApiKeyMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { keyId: '<UUID>', orgId: '<UUID>' } });
```
