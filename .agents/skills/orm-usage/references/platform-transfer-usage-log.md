# platformTransferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking

## Usage

```typescript
db.platformTransferUsageLog.findMany({ select: { id: true } }).execute()
db.platformTransferUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformTransferUsageLog.create({ data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' }, select: { id: true } }).execute()
db.platformTransferUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformTransferUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformTransferUsageLog records

```typescript
const items = await db.platformTransferUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a platformTransferUsageLog

```typescript
const item = await db.platformTransferUsageLog.create({
  data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' },
  select: { id: true }
}).execute();
```
