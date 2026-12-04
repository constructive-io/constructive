# billingHealth

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingHealth records

## Usage

```typescript
db.billingHealth.findMany({ select: { id: true } }).execute()
db.billingHealth.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingHealth.update({ where: { id: '<UUID>' }, data: { checkedAt: '<Datetime>' }, select: { id: true } }).execute()
db.billingHealth.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingHealth records

```typescript
const items = await db.billingHealth.findMany({
  select: { id: true, checkedAt: true }
}).execute();
```
