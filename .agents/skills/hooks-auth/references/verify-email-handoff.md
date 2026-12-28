# verifyEmailHandoff

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for verifyEmailHandoff

## Usage

```typescript
const { mutate } = useVerifyEmailHandoffMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { emailId: '<UUID>', password: '<String>', token: '<String>' } });
```

## Examples

### Use useVerifyEmailHandoffMutation

```typescript
const { mutate, isPending } = useVerifyEmailHandoffMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { emailId: '<UUID>', password: '<String>', token: '<String>' } });
```
