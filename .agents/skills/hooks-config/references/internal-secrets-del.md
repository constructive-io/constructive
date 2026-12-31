# _internalSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _internalSecretsDel

## Usage

```typescript
const { mutate } = use_internalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```

## Examples

### Use use_internalSecretsDelMutation

```typescript
const { mutate, isPending } = use_internalSecretsDelMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```
