# revokeSession

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for revokeSession

## Usage

```typescript
const { mutate } = useRevokeSessionMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { sessionId: '<UUID>' } });
```

## Examples

### Use useRevokeSessionMutation

```typescript
const { mutate, isPending } = useRevokeSessionMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { sessionId: '<UUID>' } });
```
