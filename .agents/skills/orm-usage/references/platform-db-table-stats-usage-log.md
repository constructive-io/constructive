# platformDbTableStatsUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables

## Usage

```typescript
db.platformDbTableStatsUsageLog.findMany({ select: { id: true } }).execute()
db.platformDbTableStatsUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformDbTableStatsUsageLog.create({ data: { capturedAt: '<Datetime>', databaseId: '<UUID>', schemaName: '<String>', sizeBytes: '<BigInt>', tableName: '<String>', totalDeletes: '<BigInt>', totalReads: '<BigInt>', totalUpdates: '<BigInt>', totalWrites: '<BigInt>' }, select: { id: true } }).execute()
db.platformDbTableStatsUsageLog.update({ where: { id: '<UUID>' }, data: { capturedAt: '<Datetime>' }, select: { id: true } }).execute()
db.platformDbTableStatsUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformDbTableStatsUsageLog records

```typescript
const items = await db.platformDbTableStatsUsageLog.findMany({
  select: { id: true, capturedAt: true }
}).execute();
```

### Create a platformDbTableStatsUsageLog

```typescript
const item = await db.platformDbTableStatsUsageLog.create({
  data: { capturedAt: '<Datetime>', databaseId: '<UUID>', schemaName: '<String>', sizeBytes: '<BigInt>', tableName: '<String>', totalDeletes: '<BigInt>', totalReads: '<BigInt>', totalUpdates: '<BigInt>', totalWrites: '<BigInt>' },
  select: { id: true }
}).execute();
```
