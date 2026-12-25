# verifyEmail

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for verifyEmail

## Usage

```typescript
const { mutate } = useVerifyEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { emailId: '<UUID>', password: '<String>', token: '<String>' } });
```

## Examples

### Use useVerifyEmailMutation

```typescript
const { mutate, isPending } = useVerifyEmailMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { emailId: '<UUID>', password: '<String>', token: '<String>' } });
```
