# billingRevenueSummaryRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingRevenueSummaryRecord records

## Usage

```typescript
db.billingRevenueSummaryRecord.findMany({ select: { id: true } }).execute()
db.billingRevenueSummaryRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingRevenueSummaryRecord.update({ where: { id: '<UUID>' }, data: { currency: '<String>' }, select: { id: true } }).execute()
db.billingRevenueSummaryRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingRevenueSummaryRecord records

```typescript
const items = await db.billingRevenueSummaryRecord.findMany({
  select: { id: true, currency: true }
}).execute();
```
