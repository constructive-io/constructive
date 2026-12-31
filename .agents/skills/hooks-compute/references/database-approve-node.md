# databaseApproveNode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for databaseApproveNode

## Usage

```typescript
const { mutate } = useDatabaseApproveNodeMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' } });
```

## Examples

### Use useDatabaseApproveNodeMutation

```typescript
const { mutate, isPending } = useDatabaseApproveNodeMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' } });
```
