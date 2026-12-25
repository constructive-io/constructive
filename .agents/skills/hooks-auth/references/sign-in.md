# signIn

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signIn

## Usage

```typescript
const { mutate } = useSignInMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: '<SignInInput>' });
```

## Examples

### Use useSignInMutation

```typescript
const { mutate, isPending } = useSignInMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: '<SignInInput>' });
```
