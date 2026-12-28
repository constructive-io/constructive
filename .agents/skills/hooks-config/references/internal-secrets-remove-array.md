# _internalSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _internalSecretsRemoveArray

## Usage

```typescript
const { mutate } = use_internalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```

## Examples

### Use use_internalSecretsRemoveArrayMutation

```typescript
const { mutate, isPending } = use_internalSecretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```
