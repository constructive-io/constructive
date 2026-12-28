# orgAgentRun

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

One supervised agent run of a thread: its placement, workspace, cursor and artifacts

## Usage

```typescript
db.orgAgentRun.findMany({ select: { id: true } }).execute()
db.orgAgentRun.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentRun.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentRun.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentRun.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentRun records

```typescript
const items = await db.orgAgentRun.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentRun

```typescript
const item = await db.orgAgentRun.create({
  data: { actorId: '<UUID>', artifacts: '<JSON>', attempt: '<Int>', baseCommit: '<String>', branch: '<String>', deadlineAt: '<Datetime>', entityId: '<UUID>', error: '<String>', executionId: '<UUID>', finishedAt: '<Datetime>', headCommit: '<String>', lastEventSeq: '<Int>', parentRunId: '<UUID>', placement: '<String>', principalId: '<UUID>', repoUrl: '<String>', startedAt: '<Datetime>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', threadId: '<UUID>', tokenUsage: '<JSON>', totalCost: '<BigFloat>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
