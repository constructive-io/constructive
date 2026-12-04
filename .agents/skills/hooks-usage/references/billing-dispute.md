# billingDispute

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingDispute data operations

## Usage

```typescript
useBillingDisputesQuery({ selection: { fields: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } } })
useBillingDisputeQuery({ id: '<UUID>', selection: { fields: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } } })
useUpdateBillingDisputeMutation({ selection: { fields: { id: true } } })
useDeleteBillingDisputeMutation({})
```

## Examples

### List all billingDisputes

```typescript
const { data, isLoading } = useBillingDisputesQuery({
  selection: { fields: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } },
});
```
