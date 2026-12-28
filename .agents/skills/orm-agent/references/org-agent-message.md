# orgAgentMessage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Message within an agent thread with TextPart/ToolPart jsonb parts

## Usage

```typescript
db.orgAgentMessage.findMany({ select: { id: true } }).execute()
db.orgAgentMessage.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentMessage.create({ data: { actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', entityId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentMessage.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentMessage.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentMessage records

```typescript
const items = await db.orgAgentMessage.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentMessage

```typescript
const item = await db.orgAgentMessage.create({
  data: { actorId: '<UUID>', agentId: '<UUID>', attachments: '<Upload>', authorRole: '<String>', deliveredRunId: '<UUID>', entityId: '<UUID>', kind: '<String>', model: '<String>', parts: '<JSON>', threadId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
