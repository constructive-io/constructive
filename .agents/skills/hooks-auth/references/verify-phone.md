# verifyPhone

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for verifyPhone

## Usage

```typescript
const { mutate } = useVerifyPhoneMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { code: '<String>', phone: '<String>' } });
```

## Examples

### Use useVerifyPhoneMutation

```typescript
const { mutate, isPending } = useVerifyPhoneMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { code: '<String>', phone: '<String>' } });
```
