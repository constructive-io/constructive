# storageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated storage usage summary rollup with peak consumption and operation counts

## Usage

```typescript
db.storageUsageSummary.findMany({ select: { id: true } }).execute()
db.storageUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.storageUsageSummary.create({ data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' }, select: { id: true } }).execute()
db.storageUsageSummary.update({ where: { id: '<UUID>' }, data: { bucketKey: '<String>' }, select: { id: true } }).execute()
db.storageUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all storageUsageSummary records

```typescript
const items = await db.storageUsageSummary.findMany({
  select: { id: true, bucketKey: true }
}).execute();
```

### Create a storageUsageSummary

```typescript
const item = await db.storageUsageSummary.create({
  data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' },
  select: { id: true }
}).execute();
```
