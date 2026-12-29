# acceptOrgInvite

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for acceptOrgInvite

## Usage

```typescript
const { mutate } = useAcceptOrgInviteMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { inviteId: '<UUID>' } });
```

## Examples

### Use useAcceptOrgInviteMutation

```typescript
const { mutate, isPending } = useAcceptOrgInviteMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { inviteId: '<UUID>' } });
```
