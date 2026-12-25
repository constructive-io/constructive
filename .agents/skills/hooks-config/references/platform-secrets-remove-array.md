# platformSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSecretsRemoveArray

## Usage

```typescript
const { mutate } = usePlatformSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```

## Examples

### Use usePlatformSecretsRemoveArrayMutation

```typescript
const { mutate, isPending } = usePlatformSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```
