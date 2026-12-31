# platformInternalSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInternalSecretsRotate

## Usage

```typescript
const { mutate } = usePlatformInternalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```

## Examples

### Use usePlatformInternalSecretsRotateMutation

```typescript
const { mutate, isPending } = usePlatformInternalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```
