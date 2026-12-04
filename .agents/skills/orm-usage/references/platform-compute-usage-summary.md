# platformComputeUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.platformComputeUsageSummary.findMany({ select: { id: true } }).execute()
db.platformComputeUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformComputeUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' }, select: { id: true } }).execute()
db.platformComputeUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.platformComputeUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformComputeUsageSummary records

```typescript
const items = await db.platformComputeUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a platformComputeUsageSummary

```typescript
const item = await db.platformComputeUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' },
  select: { id: true }
}).execute();
```
