# billingPrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingPrice data operations

## Usage

```typescript
useBillingPricesQuery({ selection: { fields: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } } })
useBillingPriceQuery({ id: '<UUID>', selection: { fields: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } } })
useUpdateBillingPriceMutation({ selection: { fields: { id: true } } })
useDeleteBillingPriceMutation({})
```

## Examples

### List all billingPrices

```typescript
const { data, isLoading } = useBillingPricesQuery({
  selection: { fields: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } },
});
```
