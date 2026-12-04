# storageUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of object storage operations with per-entity usage snapshots

## Usage

```typescript
db.storageUsageLog.findMany({ select: { id: true } }).execute()
db.storageUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.storageUsageLog.create({ data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' }, select: { id: true } }).execute()
db.storageUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.storageUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all storageUsageLog records

```typescript
const items = await db.storageUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a storageUsageLog

```typescript
const item = await db.storageUsageLog.create({
  data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' },
  select: { id: true }
}).execute();
```
