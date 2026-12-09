# billingCustomerOverviewRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingCustomerOverviewRecord data operations

## Usage

```typescript
useBillingCustomerOverviewQuery({ selection: { fields: { customerSince: true, entityId: true, externalCustomerId: true, lifecycle: true, live: true, planId: true, planStartedAt: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, usagePeak: true } } })
```

## Examples

### List all billingCustomerOverview

```typescript
const { data, isLoading } = useBillingCustomerOverviewQuery({
  selection: { fields: { customerSince: true, entityId: true, externalCustomerId: true, lifecycle: true, live: true, planId: true, planStartedAt: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, usagePeak: true } },
});
```
