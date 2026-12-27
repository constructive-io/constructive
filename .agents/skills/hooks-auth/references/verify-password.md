# verifyPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for verifyPassword

## Usage

```typescript
const { mutate } = useVerifyPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { password: '<String>' } });
```

## Examples

### Use useVerifyPasswordMutation

```typescript
const { mutate, isPending } = useVerifyPasswordMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { password: '<String>' } });
```
