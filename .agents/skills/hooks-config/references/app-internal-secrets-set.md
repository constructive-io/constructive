# appInternalSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for appInternalSecretsSet

## Usage

```typescript
const { mutate } = useAppInternalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```

## Examples

### Use useAppInternalSecretsSetMutation

```typescript
const { mutate, isPending } = useAppInternalSecretsSetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } });
```
