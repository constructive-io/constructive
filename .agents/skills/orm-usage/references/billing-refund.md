# billingRefund

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingRefund records

## Usage

```typescript
db.billingRefund.findMany({ select: { id: true } }).execute()
db.billingRefund.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingRefund.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute()
db.billingRefund.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingRefund records

```typescript
const items = await db.billingRefund.findMany({
  select: { id: true, amount: true }
}).execute();
```
