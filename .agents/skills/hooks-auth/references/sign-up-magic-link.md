# signUpMagicLink

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signUpMagicLink

## Usage

```typescript
const { mutate } = useSignUpMagicLinkMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { credentialKind: '<String>', deviceToken: '<String>', inviteToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } });
```

## Examples

### Use useSignUpMagicLinkMutation

```typescript
const { mutate, isPending } = useSignUpMagicLinkMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { credentialKind: '<String>', deviceToken: '<String>', inviteToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } });
```
