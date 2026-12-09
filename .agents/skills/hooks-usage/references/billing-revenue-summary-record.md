# billingRevenueSummaryRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingRevenueSummaryRecord data operations

## Usage

```typescript
useBillingRevenueSummaryQuery({ selection: { fields: { currency: true, customers: true, lifecycle: true, mrrMinor: true, paying: true, planId: true } } })
```

## Examples

### List all billingRevenueSummary

```typescript
const { data, isLoading } = useBillingRevenueSummaryQuery({
  selection: { fields: { currency: true, customers: true, lifecycle: true, mrrMinor: true, paying: true, planId: true } },
});
```
