# transferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.transferUsageSummary.findMany({ select: { id: true } }).execute()
db.transferUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.transferUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' }, select: { id: true } }).execute()
db.transferUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.transferUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all transferUsageSummary records

```typescript
const items = await db.transferUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a transferUsageSummary

```typescript
const item = await db.transferUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' },
  select: { id: true }
}).execute();
```
