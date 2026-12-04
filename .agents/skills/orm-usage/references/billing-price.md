# billingPrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingPrice records

## Usage

```typescript
db.billingPrice.findMany({ select: { id: true } }).execute()
db.billingPrice.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingPrice.update({ where: { id: '<UUID>' }, data: { externalPriceId: '<String>' }, select: { id: true } }).execute()
db.billingPrice.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingPrice records

```typescript
const items = await db.billingPrice.findMany({
  select: { id: true, externalPriceId: true }
}).execute();
```
