# computeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.computeUsageSummary.findMany({ select: { id: true } }).execute()
db.computeUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.computeUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' }, select: { id: true } }).execute()
db.computeUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.computeUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all computeUsageSummary records

```typescript
const items = await db.computeUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a computeUsageSummary

```typescript
const item = await db.computeUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' },
  select: { id: true }
}).execute();
```
