# platformInternalSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInternalSecretsSet

## Usage

```typescript
const { mutate } = usePlatformInternalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```

## Examples

### Use usePlatformInternalSecretsSetMutation

```typescript
const { mutate, isPending } = usePlatformInternalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```
