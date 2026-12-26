# orgBucket

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Logical storage containers that group files with shared access policies and CDN behavior

## Usage

```typescript
db.orgBucket.findMany({ select: { id: true } }).execute()
db.orgBucket.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgBucket.create({ data: { actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', ownerId: '<UUID>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' }, select: { id: true } }).execute()
db.orgBucket.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgBucket.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgBucket records

```typescript
const items = await db.orgBucket.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgBucket

```typescript
const item = await db.orgBucket.create({
  data: { actorId: '<UUID>', allowCustomKeys: '<Boolean>', allowedMimeTypes: '<String>', allowedOrigins: '<String>', description: '<String>', destinationBucketId: '<UUID>', isPublic: '<Boolean>', key: '<String>', maxFileSize: '<BigInt>', ownerId: '<UUID>', physicalName: '<String>', provisionRequestedAt: '<Datetime>', stagingTtl: '<Interval>', tags: '<String>', type: '<BucketType>' },
  select: { id: true }
}).execute();
```
