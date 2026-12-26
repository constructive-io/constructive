# platformAgentThreadRead

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

How far each actor has read a thread

## Usage

```typescript
db.platformAgentThreadRead.findMany({ select: { id: true } }).execute()
db.platformAgentThreadRead.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentThreadRead.create({ data: { actorId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.platformAgentThreadRead.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentThreadRead.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentThreadRead records

```typescript
const items = await db.platformAgentThreadRead.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a platformAgentThreadRead

```typescript
const item = await db.platformAgentThreadRead.create({
  data: { actorId: '<UUID>', seenAt: '<Datetime>', threadId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
