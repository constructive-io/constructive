# platformInferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing)

## Usage

```typescript
db.platformInferencePrice.findMany({ select: { id: true } }).execute()
db.platformInferencePrice.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformInferencePrice.create({ data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' }, select: { id: true } }).execute()
db.platformInferencePrice.update({ where: { id: '<UUID>' }, data: { cacheReadPerMillion: '<BigFloat>' }, select: { id: true } }).execute()
db.platformInferencePrice.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformInferencePrice records

```typescript
const items = await db.platformInferencePrice.findMany({
  select: { id: true, cacheReadPerMillion: true }
}).execute();
```

### Create a platformInferencePrice

```typescript
const item = await db.platformInferencePrice.create({
  data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' },
  select: { id: true }
}).execute();
```
