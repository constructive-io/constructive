# billingProduct

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingProduct records

## Usage

```typescript
db.billingProduct.findMany({ select: { id: true } }).execute()
db.billingProduct.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingProduct.update({ where: { id: '<UUID>' }, data: { externalProductId: '<String>' }, select: { id: true } }).execute()
db.billingProduct.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingProduct records

```typescript
const items = await db.billingProduct.findMany({
  select: { id: true, externalProductId: true }
}).execute();
```
