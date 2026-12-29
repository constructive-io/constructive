# unsuspendDatabase

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for unsuspendDatabase

## Usage

```typescript
const { mutate } = useUnsuspendDatabaseMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', reason: '<String>' } });
```

## Examples

### Use useUnsuspendDatabaseMutation

```typescript
const { mutate, isPending } = useUnsuspendDatabaseMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', reason: '<String>' } });
```
