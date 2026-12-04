# billingSubscription

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingSubscription records

## Usage

```typescript
db.billingSubscription.findMany({ select: { id: true } }).execute()
db.billingSubscription.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingSubscription.update({ where: { id: '<UUID>' }, data: { cancelAt: '<Datetime>' }, select: { id: true } }).execute()
db.billingSubscription.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingSubscription records

```typescript
const items = await db.billingSubscription.findMany({
  select: { id: true, cancelAt: true }
}).execute();
```
