# resetPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for resetPassword

## Usage

```typescript
const { mutate } = useResetPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { newPassword: '<String>', resetToken: '<String>', roleId: '<UUID>' } });
```

## Examples

### Use useResetPasswordMutation

```typescript
const { mutate, isPending } = useResetPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { newPassword: '<String>', resetToken: '<String>', roleId: '<UUID>' } });
```
