# billingOperation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingOperation records

## Usage

```typescript
db.billingOperation.findMany({ select: { id: true } }).execute()
db.billingOperation.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingOperation.update({ where: { id: '<UUID>' }, data: { action: '<String>' }, select: { id: true } }).execute()
db.billingOperation.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingOperation records

```typescript
const items = await db.billingOperation.findMany({
  select: { id: true, action: true }
}).execute();
```
