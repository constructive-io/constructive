# signInMagicLink

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signInMagicLink

## Usage

```typescript
const { mutate } = useSignInMagicLinkMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { credentialKind: '<String>', deviceToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } });
```

## Examples

### Use useSignInMagicLinkMutation

```typescript
const { mutate, isPending } = useSignInMagicLinkMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { credentialKind: '<String>', deviceToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } });
```
