# billingBalance

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingBalance data operations

## Usage

```typescript
useBillingBalancesQuery({ selection: { fields: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } } })
useBillingBalanceQuery({ id: '<UUID>', selection: { fields: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } } })
useUpdateBillingBalanceMutation({ selection: { fields: { id: true } } })
useDeleteBillingBalanceMutation({})
```

## Examples

### List all billingBalances

```typescript
const { data, isLoading } = useBillingBalancesQuery({
  selection: { fields: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } },
});
```
