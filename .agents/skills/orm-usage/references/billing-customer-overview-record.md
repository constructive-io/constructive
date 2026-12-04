# billingCustomerOverviewRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingCustomerOverviewRecord records

## Usage

```typescript
db.billingCustomerOverviewRecord.findMany({ select: { id: true } }).execute()
db.billingCustomerOverviewRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingCustomerOverviewRecord.update({ where: { id: '<UUID>' }, data: { customerSince: '<Datetime>' }, select: { id: true } }).execute()
db.billingCustomerOverviewRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingCustomerOverviewRecord records

```typescript
const items = await db.billingCustomerOverviewRecord.findMany({
  select: { id: true, customerSince: true }
}).execute();
```
