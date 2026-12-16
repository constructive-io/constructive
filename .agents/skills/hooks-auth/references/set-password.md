# setPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setPassword

## Usage

```typescript
const { mutate } = useSetPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { currentPassword: '<String>', newPassword: '<String>', signOutOtherSessions: '<Boolean>' } });
```

## Examples

### Use useSetPasswordMutation

```typescript
const { mutate, isPending } = useSetPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { currentPassword: '<String>', newPassword: '<String>', signOutOtherSessions: '<Boolean>' } });
```
