# billingDispute

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingDispute records

## Usage

```typescript
db.billingDispute.findMany({ select: { id: true } }).execute()
db.billingDispute.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingDispute.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute()
db.billingDispute.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingDispute records

```typescript
const items = await db.billingDispute.findMany({
  select: { id: true, amount: true }
}).execute();
```
