# billingHealth

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingHealth data operations

## Usage

```typescript
useBillingHealthsQuery({ selection: { fields: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } } })
useBillingHealthQuery({ id: '<UUID>', selection: { fields: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } } })
useUpdateBillingHealthMutation({ selection: { fields: { id: true } } })
useDeleteBillingHealthMutation({})
```

## Examples

### List all billingHealths

```typescript
const { data, isLoading } = useBillingHealthsQuery({
  selection: { fields: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } },
});
```
