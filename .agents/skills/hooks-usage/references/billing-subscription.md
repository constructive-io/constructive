# billingSubscription

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingSubscription data operations

## Usage

```typescript
useBillingSubscriptionsQuery({ selection: { fields: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } } })
useBillingSubscriptionQuery({ id: '<UUID>', selection: { fields: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } } })
useUpdateBillingSubscriptionMutation({ selection: { fields: { id: true } } })
useDeleteBillingSubscriptionMutation({})
```

## Examples

### List all billingSubscriptions

```typescript
const { data, isLoading } = useBillingSubscriptionsQuery({
  selection: { fields: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } },
});
```
