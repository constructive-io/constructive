# billingBalance

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingBalance records

## Usage

```typescript
db.billingBalance.findMany({ select: { id: true } }).execute()
db.billingBalance.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingBalance.update({ where: { id: '<UUID>' }, data: { currentUsage: '<BigFloat>' }, select: { id: true } }).execute()
db.billingBalance.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingBalance records

```typescript
const items = await db.billingBalance.findMany({
  select: { id: true, currentUsage: true }
}).execute();
```
