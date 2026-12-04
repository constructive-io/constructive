# platformStorageUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of object storage operations with per-entity usage snapshots

## Usage

```typescript
db.platformStorageUsageLog.findMany({ select: { id: true } }).execute()
db.platformStorageUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformStorageUsageLog.create({ data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' }, select: { id: true } }).execute()
db.platformStorageUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformStorageUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformStorageUsageLog records

```typescript
const items = await db.platformStorageUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a platformStorageUsageLog

```typescript
const item = await db.platformStorageUsageLog.create({
  data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' },
  select: { id: true }
}).execute();
```
