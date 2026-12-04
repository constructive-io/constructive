# platformDbQueryStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated query execution time usage summary rollup

## Usage

```typescript
db.platformDbQueryStatsUsageSummary.findMany({ select: { id: true } }).execute()
db.platformDbQueryStatsUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformDbQueryStatsUsageSummary.create({ data: { avgReadTimeMs: '<BigFloat>', avgWriteTimeMs: '<BigFloat>', databaseId: '<UUID>', date: '<Date>', maxReadTimeMs: '<BigFloat>', maxWriteTimeMs: '<BigFloat>', sampleCount: '<Int>' }, select: { id: true } }).execute()
db.platformDbQueryStatsUsageSummary.update({ where: { id: '<UUID>' }, data: { avgReadTimeMs: '<BigFloat>' }, select: { id: true } }).execute()
db.platformDbQueryStatsUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformDbQueryStatsUsageSummary records

```typescript
const items = await db.platformDbQueryStatsUsageSummary.findMany({
  select: { id: true, avgReadTimeMs: true }
}).execute();
```

### Create a platformDbQueryStatsUsageSummary

```typescript
const item = await db.platformDbQueryStatsUsageSummary.create({
  data: { avgReadTimeMs: '<BigFloat>', avgWriteTimeMs: '<BigFloat>', databaseId: '<UUID>', date: '<Date>', maxReadTimeMs: '<BigFloat>', maxWriteTimeMs: '<BigFloat>', sampleCount: '<Int>' },
  select: { id: true }
}).execute();
```
