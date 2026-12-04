# transferUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking

## Usage

```typescript
db.transferUsageLog.findMany({ select: { id: true } }).execute()
db.transferUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.transferUsageLog.create({ data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' }, select: { id: true } }).execute()
db.transferUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.transferUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all transferUsageLog records

```typescript
const items = await db.transferUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a transferUsageLog

```typescript
const item = await db.transferUsageLog.create({
  data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' },
  select: { id: true }
}).execute();
```
