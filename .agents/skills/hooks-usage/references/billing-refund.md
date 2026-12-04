# billingRefund

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingRefund data operations

## Usage

```typescript
useBillingRefundsQuery({ selection: { fields: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } } })
useBillingRefundQuery({ id: '<UUID>', selection: { fields: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } } })
useUpdateBillingRefundMutation({ selection: { fields: { id: true } } })
useDeleteBillingRefundMutation({})
```

## Examples

### List all billingRefunds

```typescript
const { data, isLoading } = useBillingRefundsQuery({
  selection: { fields: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } },
});
```
