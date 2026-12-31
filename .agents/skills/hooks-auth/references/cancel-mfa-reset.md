# cancelMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for cancelMfaReset

## Usage

```typescript
const { mutate } = useCancelMfaResetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { targetUserId: '<UUID>' } });
```

## Examples

### Use useCancelMfaResetMutation

```typescript
const { mutate, isPending } = useCancelMfaResetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { targetUserId: '<UUID>' } });
```
