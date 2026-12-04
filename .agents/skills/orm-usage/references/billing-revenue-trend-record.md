# billingRevenueTrendRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingRevenueTrendRecord records

## Usage

```typescript
db.billingRevenueTrendRecord.findMany({ select: { id: true } }).execute()
db.billingRevenueTrendRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingRevenueTrendRecord.update({ where: { id: '<UUID>' }, data: { amountMinor: '<BigInt>' }, select: { id: true } }).execute()
db.billingRevenueTrendRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingRevenueTrendRecord records

```typescript
const items = await db.billingRevenueTrendRecord.findMany({
  select: { id: true, amountMinor: true }
}).execute();
```
