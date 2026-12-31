# _secretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _secretsDel

## Usage

```typescript
const { mutate } = use_secretsDelMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```

## Examples

### Use use_secretsDelMutation

```typescript
const { mutate, isPending } = use_secretsDelMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>' } });
```
