# billingBalance

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingBalance data operations

## Usage

```typescript
useBillingBalancesQuery({ selection: { fields: { currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true } } })
useBillingBalanceQuery({ id: '<UUID>', selection: { fields: { currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true } } })
useUpdateBillingBalanceMutation({ selection: { fields: { id: true } } })
useDeleteBillingBalanceMutation({})
```

## Examples

### List all billingBalances

```typescript
const { data, isLoading } = useBillingBalancesQuery({
  selection: { fields: { currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true } },
});
```
