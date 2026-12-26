# acceptAppInvite

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for acceptAppInvite

## Usage

```typescript
const { mutate } = useAcceptAppInviteMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { inviteId: '<UUID>' } });
```

## Examples

### Use useAcceptAppInviteMutation

```typescript
const { mutate, isPending } = useAcceptAppInviteMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { inviteId: '<UUID>' } });
```
