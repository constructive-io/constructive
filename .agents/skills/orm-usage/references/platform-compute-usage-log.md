# platformComputeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of job completions with duration and status

## Usage

```typescript
db.platformComputeUsageLog.findMany({ select: { id: true } }).execute()
db.platformComputeUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformComputeUsageLog.create({ data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' }, select: { id: true } }).execute()
db.platformComputeUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformComputeUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformComputeUsageLog records

```typescript
const items = await db.platformComputeUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a platformComputeUsageLog

```typescript
const item = await db.platformComputeUsageLog.create({
  data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' },
  select: { id: true }
}).execute();
```
