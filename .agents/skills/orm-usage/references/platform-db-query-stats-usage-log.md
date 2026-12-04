# platformDbQueryStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned log of query execution time from pg_stat_statements

## Usage

```typescript
db.platformDbQueryStatsUsageLog.findMany({ select: { id: true } }).execute()
db.platformDbQueryStatsUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformDbQueryStatsUsageLog.create({ data: { capturedAt: '<Datetime>', databaseId: '<UUID>', readTimeMs: '<BigFloat>', writeTimeMs: '<BigFloat>' }, select: { id: true } }).execute()
db.platformDbQueryStatsUsageLog.update({ where: { id: '<UUID>' }, data: { capturedAt: '<Datetime>' }, select: { id: true } }).execute()
db.platformDbQueryStatsUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformDbQueryStatsUsageLog records

```typescript
const items = await db.platformDbQueryStatsUsageLog.findMany({
  select: { id: true, capturedAt: true }
}).execute();
```

### Create a platformDbQueryStatsUsageLog

```typescript
const item = await db.platformDbQueryStatsUsageLog.create({
  data: { capturedAt: '<Datetime>', databaseId: '<UUID>', readTimeMs: '<BigFloat>', writeTimeMs: '<BigFloat>' },
  select: { id: true }
}).execute();
```
