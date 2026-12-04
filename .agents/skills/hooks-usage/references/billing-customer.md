# billingCustomer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingCustomer data operations

## Usage

```typescript
useBillingCustomersQuery({ selection: { fields: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } } })
useBillingCustomerQuery({ id: '<UUID>', selection: { fields: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } } })
useUpdateBillingCustomerMutation({ selection: { fields: { id: true } } })
useDeleteBillingCustomerMutation({})
```

## Examples

### List all billingCustomers

```typescript
const { data, isLoading } = useBillingCustomersQuery({
  selection: { fields: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } },
});
```
