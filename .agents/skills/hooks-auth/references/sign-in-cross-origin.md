# signInCrossOrigin

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signInCrossOrigin

## Usage

```typescript
const { mutate } = useSignInCrossOriginMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { credentialKind: '<String>', token: '<String>' } });
```

## Examples

### Use useSignInCrossOriginMutation

```typescript
const { mutate, isPending } = useSignInCrossOriginMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { credentialKind: '<String>', token: '<String>' } });
```
