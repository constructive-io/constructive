# databaseAddNode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseAddNode

## Usage

```typescript
const { mutate } = useDatabaseAddNodeMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: '<DatabaseAddNodeInput>' });
```

## Examples

### Use useDatabaseAddNodeMutation

```typescript
const { mutate, isPending } = useDatabaseAddNodeMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: '<DatabaseAddNodeInput>' });
```
