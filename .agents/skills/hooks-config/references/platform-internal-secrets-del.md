# platformInternalSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformInternalSecretsDel

## Usage

```typescript
const { mutate } = usePlatformInternalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { realm: '<String>', secretName: '<String>' } });
```

## Examples

### Use usePlatformInternalSecretsDelMutation

```typescript
const { mutate, isPending } = usePlatformInternalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { realm: '<String>', secretName: '<String>' } });
```
