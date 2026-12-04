# billingCustomer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingCustomer records

## Usage

```typescript
db.billingCustomer.findMany({ select: { id: true } }).execute()
db.billingCustomer.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingCustomer.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute()
db.billingCustomer.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingCustomer records

```typescript
const items = await db.billingCustomer.findMany({
  select: { id: true, entityId: true }
}).execute();
```
