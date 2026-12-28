# reviewMfaRecoveryRequest

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for reviewMfaRecoveryRequest

## Usage

```typescript
const { mutate } = useReviewMfaRecoveryRequestMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { action: '<String>', note: '<String>', recoveryRequestId: '<UUID>' } });
```

## Examples

### Use useReviewMfaRecoveryRequestMutation

```typescript
const { mutate, isPending } = useReviewMfaRecoveryRequestMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { action: '<String>', note: '<String>', recoveryRequestId: '<UUID>' } });
```
