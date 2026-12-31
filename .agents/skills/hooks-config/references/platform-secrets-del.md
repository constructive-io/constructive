# platformSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSecretsDel

## Usage

```typescript
const { mutate } = usePlatformSecretsDelMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { namespaceId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```

## Examples

### Use usePlatformSecretsDelMutation

```typescript
const { mutate, isPending } = usePlatformSecretsDelMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { namespaceId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```
