# _internalSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _internalSecretsSet

## Usage

```typescript
const { mutate } = use_internalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', scopeDatabaseId: '<UUID>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```

## Examples

### Use use_internalSecretsSetMutation

```typescript
const { mutate, isPending } = use_internalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', scopeDatabaseId: '<UUID>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```
