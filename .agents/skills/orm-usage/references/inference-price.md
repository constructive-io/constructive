# inferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing)

## Usage

```typescript
db.inferencePrice.findMany({ select: { id: true } }).execute()
db.inferencePrice.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.inferencePrice.create({ data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' }, select: { id: true } }).execute()
db.inferencePrice.update({ where: { id: '<UUID>' }, data: { cacheReadPerMillion: '<BigFloat>' }, select: { id: true } }).execute()
db.inferencePrice.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all inferencePrice records

```typescript
const items = await db.inferencePrice.findMany({
  select: { id: true, cacheReadPerMillion: true }
}).execute();
```

### Create a inferencePrice

```typescript
const item = await db.inferencePrice.create({
  data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' },
  select: { id: true }
}).execute();
```
