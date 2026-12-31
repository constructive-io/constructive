# ensureAuthCsrf

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for ensureAuthCsrf

## Usage

```typescript
const { mutate } = useEnsureAuthCsrfMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { existingToken: '<String>' } });
```

## Examples

### Use useEnsureAuthCsrfMutation

```typescript
const { mutate, isPending } = useEnsureAuthCsrfMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { existingToken: '<String>' } });
```
