# provisionOrgUser

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for provisionOrgUser

## Usage

```typescript
const { mutate } = useProvisionOrgUserMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { email: '<String>', entityId: '<UUID>', isReadOnly: '<Boolean>', phone: '<String>', profileId: '<UUID>' } });
```

## Examples

### Use useProvisionOrgUserMutation

```typescript
const { mutate, isPending } = useProvisionOrgUserMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { email: '<String>', entityId: '<UUID>', isReadOnly: '<Boolean>', phone: '<String>', profileId: '<UUID>' } });
```
