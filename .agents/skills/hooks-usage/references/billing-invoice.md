# billingInvoice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for BillingInvoice data operations

## Usage

```typescript
useBillingInvoicesQuery({ selection: { fields: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } } })
useBillingInvoiceQuery({ id: '<UUID>', selection: { fields: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } } })
useUpdateBillingInvoiceMutation({ selection: { fields: { id: true } } })
useDeleteBillingInvoiceMutation({})
```

## Examples

### List all billingInvoices

```typescript
const { data, isLoading } = useBillingInvoicesQuery({
  selection: { fields: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } },
});
```
