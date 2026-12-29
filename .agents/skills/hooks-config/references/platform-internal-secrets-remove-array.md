# platformInternalSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInternalSecretsRemoveArray

## Usage

```typescript
const { mutate } = usePlatformInternalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { realm: '<String>', secretNames: '<String>' } });
```

## Examples

### Use usePlatformInternalSecretsRemoveArrayMutation

```typescript
const { mutate, isPending } = usePlatformInternalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { realm: '<String>', secretNames: '<String>' } });
```
