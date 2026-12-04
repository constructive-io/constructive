# platformInferenceUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.platformInferenceUsageSummary.findMany({ select: { id: true } }).execute()
db.platformInferenceUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformInferenceUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' }, select: { id: true } }).execute()
db.platformInferenceUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.platformInferenceUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformInferenceUsageSummary records

```typescript
const items = await db.platformInferenceUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a platformInferenceUsageSummary

```typescript
const item = await db.platformInferenceUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' },
  select: { id: true }
}).execute();
```
