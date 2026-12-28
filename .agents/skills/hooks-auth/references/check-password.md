# checkPassword

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for checkPassword

## Usage

```typescript
const { mutate } = useCheckPasswordMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { password: '<String>' } });
```

## Examples

### Use useCheckPasswordMutation

```typescript
const { mutate, isPending } = useCheckPasswordMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { password: '<String>' } });
```
