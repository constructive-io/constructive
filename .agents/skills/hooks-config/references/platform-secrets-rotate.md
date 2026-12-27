# platformSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSecretsRotate

## Usage

```typescript
const { mutate } = usePlatformSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```

## Examples

### Use usePlatformSecretsRotateMutation

```typescript
const { mutate, isPending } = usePlatformSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```
