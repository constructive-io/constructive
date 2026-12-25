# forgotPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for forgotPassword

## Usage

```typescript
const { mutate } = useForgotPasswordMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { email: '<Email>' } });
```

## Examples

### Use useForgotPasswordMutation

```typescript
const { mutate, isPending } = useForgotPasswordMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { email: '<Email>' } });
```
