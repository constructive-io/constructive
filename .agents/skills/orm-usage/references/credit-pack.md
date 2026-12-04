# creditPack

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Purchasable bundles of credits for a billing meter

## Usage

```typescript
db.creditPack.findMany({ select: { id: true } }).execute()
db.creditPack.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.creditPack.create({ data: { amount: '<BigInt>', creditType: '<String>', currency: '<String>', description: '<String>', displayName: '<String>', expiresAfter: '<Interval>', isActive: '<Boolean>', meterId: '<UUID>', price: '<BigInt>', slug: '<String>' }, select: { id: true } }).execute()
db.creditPack.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute()
db.creditPack.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all creditPack records

```typescript
const items = await db.creditPack.findMany({
  select: { id: true, amount: true }
}).execute();
```

### Create a creditPack

```typescript
const item = await db.creditPack.create({
  data: { amount: '<BigInt>', creditType: '<String>', currency: '<String>', description: '<String>', displayName: '<String>', expiresAfter: '<Interval>', isActive: '<Boolean>', meterId: '<UUID>', price: '<BigInt>', slug: '<String>' },
  select: { id: true }
}).execute();
```
