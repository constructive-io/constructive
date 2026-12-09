# billingRevenueTrendRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingRevenueTrendRecord data operations

## Usage

```typescript
useBillingRevenueTrendQuery({ selection: { fields: { amountMinor: true, currency: true, month: true } } })
```

## Examples

### List all billingRevenueTrend

```typescript
const { data, isLoading } = useBillingRevenueTrendQuery({
  selection: { fields: { amountMinor: true, currency: true, month: true } },
});
```
