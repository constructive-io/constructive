# _internalSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _internalSecretsRotate

## Usage

```typescript
const { mutate } = use_internalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', databaseId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```

## Examples

### Use use_internalSecretsRotateMutation

```typescript
const { mutate, isPending } = use_internalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', databaseId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```
