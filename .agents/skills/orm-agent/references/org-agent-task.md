# orgAgentTask

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Task within a plan, with ordering and optional approval gates

## Usage

```typescript
db.orgAgentTask.findMany({ select: { id: true } }).execute()
db.orgAgentTask.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentTask.create({ data: { actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', entityId: '<UUID>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentTask.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentTask.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentTask records

```typescript
const items = await db.orgAgentTask.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentTask

```typescript
const item = await db.orgAgentTask.create({
  data: { actorId: '<UUID>', approvalFeedback: '<String>', approvalStatus: '<String>', approvedAt: '<Datetime>', approvedBy: '<UUID>', description: '<String>', entityId: '<UUID>', error: '<String>', orderIndex: '<Int>', planId: '<UUID>', requiresApproval: '<Boolean>', source: '<String>', status: '<String>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
