# inferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.inferenceUsageSummary.findMany({ select: { id: true } }).execute()
db.inferenceUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.inferenceUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' }, select: { id: true } }).execute()
db.inferenceUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.inferenceUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all inferenceUsageSummary records

```typescript
const items = await db.inferenceUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a inferenceUsageSummary

```typescript
const item = await db.inferenceUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' },
  select: { id: true }
}).execute();
```
