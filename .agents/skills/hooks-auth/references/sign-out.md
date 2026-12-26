# signOut

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for signOut

## Usage

```typescript
const { mutate } = useSignOutMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: '<SignOutInput>' });
```

## Examples

### Use useSignOutMutation

```typescript
const { mutate, isPending } = useSignOutMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: '<SignOutInput>' });
```
