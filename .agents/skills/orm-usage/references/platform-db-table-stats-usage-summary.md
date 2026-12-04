# platformDbTableStatsUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated per-table statistics usage summary rollup

## Usage

```typescript
db.platformDbTableStatsUsageSummary.findMany({ select: { id: true } }).execute()
db.platformDbTableStatsUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformDbTableStatsUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', maxReads: '<BigInt>', maxSizeBytes: '<BigInt>', maxWrites: '<BigInt>', sampleCount: '<Int>', schemaName: '<String>', tableName: '<String>' }, select: { id: true } }).execute()
db.platformDbTableStatsUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.platformDbTableStatsUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformDbTableStatsUsageSummary records

```typescript
const items = await db.platformDbTableStatsUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a platformDbTableStatsUsageSummary

```typescript
const item = await db.platformDbTableStatsUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', maxReads: '<BigInt>', maxSizeBytes: '<BigInt>', maxWrites: '<BigInt>', sampleCount: '<Int>', schemaName: '<String>', tableName: '<String>' },
  select: { id: true }
}).execute();
```
