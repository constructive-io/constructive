# requestMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for requestMfaReset

## Usage

```typescript
const { mutate } = useRequestMfaResetMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { targetUserId: '<UUID>' } });
```

## Examples

### Use useRequestMfaResetMutation

```typescript
const { mutate, isPending } = useRequestMfaResetMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { targetUserId: '<UUID>' } });
```
