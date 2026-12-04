# billingProviderState

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for BillingProviderState records

## Usage

```typescript
db.billingProviderState.findMany({ select: { id: true } }).execute()
db.billingProviderState.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.billingProviderState.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute()
db.billingProviderState.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all billingProviderState records

```typescript
const items = await db.billingProviderState.findMany({
  select: { id: true, entityId: true }
}).execute();
```
