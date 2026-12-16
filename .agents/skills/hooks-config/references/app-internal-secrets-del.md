# appInternalSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for appInternalSecretsDel

## Usage

```typescript
const { mutate } = useAppInternalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { realm: '<String>', secretName: '<String>' } });
```

## Examples

### Use useAppInternalSecretsDelMutation

```typescript
const { mutate, isPending } = useAppInternalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { realm: '<String>', secretName: '<String>' } });
```
