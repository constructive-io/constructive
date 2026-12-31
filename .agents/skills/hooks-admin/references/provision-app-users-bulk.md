# provisionAppUsersBulk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for provisionAppUsersBulk

## Usage

```typescript
const { mutate } = useProvisionAppUsersBulkMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { users: '<JSON>' } });
```

## Examples

### Use useProvisionAppUsersBulkMutation

```typescript
const { mutate, isPending } = useProvisionAppUsersBulkMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { users: '<JSON>' } });
```
