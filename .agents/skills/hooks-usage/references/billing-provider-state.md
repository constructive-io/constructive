# billingProviderState

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingProviderState data operations

## Usage

```typescript
useBillingProviderStatesQuery({ selection: { fields: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } } })
useBillingProviderStateQuery({ id: '<UUID>', selection: { fields: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } } })
useUpdateBillingProviderStateMutation({ selection: { fields: { id: true } } })
useDeleteBillingProviderStateMutation({})
```

## Examples

### List all billingProviderStates

```typescript
const { data, isLoading } = useBillingProviderStatesQuery({
  selection: { fields: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } },
});
```
