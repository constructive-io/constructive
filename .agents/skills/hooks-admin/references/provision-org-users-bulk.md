# provisionOrgUsersBulk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for provisionOrgUsersBulk

## Usage

```typescript
const { mutate } = useProvisionOrgUsersBulkMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', users: '<JSON>' } });
```

## Examples

### Use useProvisionOrgUsersBulkMutation

```typescript
const { mutate, isPending } = useProvisionOrgUsersBulkMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', users: '<JSON>' } });
```
