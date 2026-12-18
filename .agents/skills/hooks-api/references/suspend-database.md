# suspendDatabase

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for suspendDatabase

## Usage

```typescript
const { mutate } = useSuspendDatabaseMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { databaseId: '<UUID>', reason: '<String>' } });
```

## Examples

### Use useSuspendDatabaseMutation

```typescript
const { mutate, isPending } = useSuspendDatabaseMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { databaseId: '<UUID>', reason: '<String>' } });
```
