# billingOperation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingOperation data operations

## Usage

```typescript
useBillingOperationsQuery({ selection: { fields: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } } })
useBillingOperationQuery({ id: '<UUID>', selection: { fields: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } } })
useUpdateBillingOperationMutation({ selection: { fields: { id: true } } })
useDeleteBillingOperationMutation({})
```

## Examples

### List all billingOperations

```typescript
const { data, isLoading } = useBillingOperationsQuery({
  selection: { fields: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } },
});
```
