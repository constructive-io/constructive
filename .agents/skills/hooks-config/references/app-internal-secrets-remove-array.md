# appInternalSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for appInternalSecretsRemoveArray

## Usage

```typescript
const { mutate } = useAppInternalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { realm: '<String>', secretNames: '<String>' } });
```

## Examples

### Use useAppInternalSecretsRemoveArrayMutation

```typescript
const { mutate, isPending } = useAppInternalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { realm: '<String>', secretNames: '<String>' } });
```
