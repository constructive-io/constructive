# orgAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
db.orgAgentThreadRead.findMany({ select: { id: true } }).execute()
db.orgAgentThreadRead.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentThreadRead.create({ data: { actorId: '<UUID>', entityId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentThreadRead.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentThreadRead records

```typescript
const items = await db.orgAgentThreadRead.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentThreadRead

```typescript
const item = await db.orgAgentThreadRead.create({
  data: { actorId: '<UUID>', entityId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
