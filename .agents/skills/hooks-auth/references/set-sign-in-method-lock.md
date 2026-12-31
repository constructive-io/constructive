# setSignInMethodLock

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setSignInMethodLock

## Usage

```typescript
const { mutate } = useSetSignInMethodLockMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { locked: '<Boolean>' } });
```

## Examples

### Use useSetSignInMethodLockMutation

```typescript
const { mutate, isPending } = useSetSignInMethodLockMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { locked: '<Boolean>' } });
```
