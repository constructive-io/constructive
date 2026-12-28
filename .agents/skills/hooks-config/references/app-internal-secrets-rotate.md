# appInternalSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for appInternalSecretsRotate

## Usage

```typescript
const { mutate } = useAppInternalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```

## Examples

### Use useAppInternalSecretsRotateMutation

```typescript
const { mutate, isPending } = useAppInternalSecretsRotateMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } });
```
