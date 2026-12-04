# platformRefusalLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches

## Usage

```typescript
db.platformRefusalLog.findMany({ select: { id: true } }).execute()
db.platformRefusalLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformRefusalLog.create({ data: { count: '<BigInt>', databaseId: '<UUID>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', minuteBucket: '<Datetime>', reason: '<String>', routeKey: '<String>', sourceBucket: '<String>' }, select: { id: true } }).execute()
db.platformRefusalLog.update({ where: { id: '<UUID>' }, data: { count: '<BigInt>' }, select: { id: true } }).execute()
db.platformRefusalLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformRefusalLog records

```typescript
const items = await db.platformRefusalLog.findMany({
  select: { id: true, count: true }
}).execute();
```

### Create a platformRefusalLog

```typescript
const item = await db.platformRefusalLog.create({
  data: { count: '<BigInt>', databaseId: '<UUID>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', minuteBucket: '<Datetime>', reason: '<String>', routeKey: '<String>', sourceBucket: '<String>' },
  select: { id: true }
}).execute();
```
