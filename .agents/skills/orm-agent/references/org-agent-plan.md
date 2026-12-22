# orgAgentPlan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Workflow plan attached to an agent thread with ordered tasks and optional approval gates

## Usage

```typescript
db.orgAgentPlan.findMany({ select: { id: true } }).execute()
db.orgAgentPlan.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentPlan.create({ data: { description: '<String>', entityId: '<UUID>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentPlan.update({ where: { id: '<UUID>' }, data: { description: '<String>' }, select: { id: true } }).execute()
db.orgAgentPlan.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentPlan records

```typescript
const items = await db.orgAgentPlan.findMany({
  select: { id: true, description: true }
}).execute();
```

### Create a orgAgentPlan

```typescript
const item = await db.orgAgentPlan.create({
  data: { description: '<String>', entityId: '<UUID>', ownerId: '<UUID>', status: '<String>', threadId: '<UUID>', title: '<String>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
