# platformTransferUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation

## Usage

```typescript
db.platformTransferUsageSummary.findMany({ select: { id: true } }).execute()
db.platformTransferUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformTransferUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' }, select: { id: true } }).execute()
db.platformTransferUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.platformTransferUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformTransferUsageSummary records

```typescript
const items = await db.platformTransferUsageSummary.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a platformTransferUsageSummary

```typescript
const item = await db.platformTransferUsageSummary.create({
  data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' },
  select: { id: true }
}).execute();
```
