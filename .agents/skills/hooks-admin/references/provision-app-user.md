# provisionAppUser

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for provisionAppUser

## Usage

```typescript
const { mutate } = useProvisionAppUserMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { email: '<String>', phone: '<String>', profileId: '<UUID>' } });
```

## Examples

### Use useProvisionAppUserMutation

```typescript
const { mutate, isPending } = useProvisionAppUserMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { email: '<String>', phone: '<String>', profileId: '<UUID>' } });
```
