# billingPaymentsAfterEndRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingPaymentsAfterEndRecord data operations

## Usage

```typescript
useBillingPaymentsAfterEndQuery({ selection: { fields: { amountPaid: true, currency: true, endedAt: true, entityId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, paidAt: true } } })
```

## Examples

### List all billingPaymentsAfterEnd

```typescript
const { data, isLoading } = useBillingPaymentsAfterEndQuery({
  selection: { fields: { amountPaid: true, currency: true, endedAt: true, entityId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, paidAt: true } },
});
```
