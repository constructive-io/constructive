# platformRefusalUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks

## Usage

```typescript
db.platformRefusalUsageSummary.findMany({ select: { id: true } }).execute()
db.platformRefusalUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformRefusalUsageSummary.create({ data: { count: '<BigInt>', databaseId: '<UUID>', date: '<Date>', distinctSources: '<Int>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', reason: '<String>', routeKey: '<String>' }, select: { id: true } }).execute()
db.platformRefusalUsageSummary.update({ where: { id: '<UUID>' }, data: { count: '<BigInt>' }, select: { id: true } }).execute()
db.platformRefusalUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformRefusalUsageSummary records

```typescript
const items = await db.platformRefusalUsageSummary.findMany({
  select: { id: true, count: true }
}).execute();
```

### Create a platformRefusalUsageSummary

```typescript
const item = await db.platformRefusalUsageSummary.create({
  data: { count: '<BigInt>', databaseId: '<UUID>', date: '<Date>', distinctSources: '<Int>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', reason: '<String>', routeKey: '<String>' },
  select: { id: true }
}).execute();
```
