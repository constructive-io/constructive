# platformStorageUsageSummary

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Pre-aggregated storage usage summary rollup with peak consumption and operation counts

## Usage

```typescript
db.platformStorageUsageSummary.findMany({ select: { id: true } }).execute()
db.platformStorageUsageSummary.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformStorageUsageSummary.create({ data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' }, select: { id: true } }).execute()
db.platformStorageUsageSummary.update({ where: { id: '<UUID>' }, data: { bucketKey: '<String>' }, select: { id: true } }).execute()
db.platformStorageUsageSummary.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformStorageUsageSummary records

```typescript
const items = await db.platformStorageUsageSummary.findMany({
  select: { id: true, bucketKey: true }
}).execute();
```

### Create a platformStorageUsageSummary

```typescript
const item = await db.platformStorageUsageSummary.create({
  data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' },
  select: { id: true }
}).execute();
```
