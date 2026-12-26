# requestMagicLink

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for requestMagicLink

## Usage

```typescript
const { mutate } = useRequestMagicLinkMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { codeChallenge: '<String>', email: '<String>', nativeRedirectUri: '<String>', next: '<String>' } });
```

## Examples

### Use useRequestMagicLinkMutation

```typescript
const { mutate, isPending } = useRequestMagicLinkMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { codeChallenge: '<String>', email: '<String>', nativeRedirectUri: '<String>', next: '<String>' } });
```
