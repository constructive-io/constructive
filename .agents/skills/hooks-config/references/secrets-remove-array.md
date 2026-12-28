# _secretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for _secretsRemoveArray

## Usage

```typescript
const { mutate } = use_secretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```

## Examples

### Use use_secretsRemoveArrayMutation

```typescript
const { mutate, isPending } = use_secretsRemoveArrayMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } });
```
