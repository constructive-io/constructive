# signUp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signUp

## Usage

```typescript
const { mutate } = useSignUpMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: '<SignUpInput>' });
```

## Examples

### Use useSignUpMutation

```typescript
const { mutate, isPending } = useSignUpMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: '<SignUpInput>' });
```
