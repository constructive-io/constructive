# agentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
db.agentThreadRead.findMany({ select: { id: true } }).execute()
db.agentThreadRead.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentThreadRead.create({ data: { actorId: '<UUID>', databaseId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.agentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.agentThreadRead.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentThreadRead records

```typescript
const items = await db.agentThreadRead.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a agentThreadRead

```typescript
const item = await db.agentThreadRead.create({
  data: { actorId: '<UUID>', databaseId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
