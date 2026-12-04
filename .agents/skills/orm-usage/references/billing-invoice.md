# billingInvoice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingInvoice records

## Usage

```typescript
db.billingInvoice.findMany({ select: { id: true } }).execute()
db.billingInvoice.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingInvoice.update({ where: { id: '<UUID>' }, data: { amountDue: '<BigInt>' }, select: { id: true } }).execute()
db.billingInvoice.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingInvoice records

```typescript
const items = await db.billingInvoice.findMany({
  select: { id: true, amountDue: true }
}).execute();
```
