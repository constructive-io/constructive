# billingPaymentsAfterEndRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingPaymentsAfterEndRecord records

## Usage

```typescript
db.billingPaymentsAfterEndRecord.findMany({ select: { id: true } }).execute()
db.billingPaymentsAfterEndRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingPaymentsAfterEndRecord.update({ where: { id: '<UUID>' }, data: { amountPaid: '<BigInt>' }, select: { id: true } }).execute()
db.billingPaymentsAfterEndRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingPaymentsAfterEndRecord records

```typescript
const items = await db.billingPaymentsAfterEndRecord.findMany({
  select: { id: true, amountPaid: true }
}).execute();
```
