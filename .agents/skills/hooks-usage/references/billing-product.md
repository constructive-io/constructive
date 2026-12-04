# billingProduct

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingProduct data operations

## Usage

```typescript
useBillingProductsQuery({ selection: { fields: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } } })
useBillingProductQuery({ id: '<UUID>', selection: { fields: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } } })
useUpdateBillingProductMutation({ selection: { fields: { id: true } } })
useDeleteBillingProductMutation({})
```

## Examples

### List all billingProducts

```typescript
const { data, isLoading } = useBillingProductsQuery({
  selection: { fields: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } },
});
```
