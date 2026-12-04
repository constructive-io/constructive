# computeUsageLog

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Partitioned append-only log of job completions with duration and status

## Usage

```typescript
db.computeUsageLog.findMany({ select: { id: true } }).execute()
db.computeUsageLog.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.computeUsageLog.create({ data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' }, select: { id: true } }).execute()
db.computeUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.computeUsageLog.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all computeUsageLog records

```typescript
const items = await db.computeUsageLog.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a computeUsageLog

```typescript
const item = await db.computeUsageLog.create({
  data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' },
  select: { id: true }
}).execute();
```
