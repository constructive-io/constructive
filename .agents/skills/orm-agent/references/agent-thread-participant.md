# agentThreadParticipant

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent that takes part in a thread besides the thread's own assistant

## Usage

```typescript
db.agentThreadParticipant.findMany({ select: { id: true } }).execute()
db.agentThreadParticipant.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentThreadParticipant.create({ data: { agentId: '<UUID>', databaseId: '<UUID>', ownerId: '<UUID>', threadId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.agentThreadParticipant.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute()
db.agentThreadParticipant.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentThreadParticipant records

```typescript
const items = await db.agentThreadParticipant.findMany({
  select: { id: true, agentId: true }
}).execute();
```

### Create a agentThreadParticipant

```typescript
const item = await db.agentThreadParticipant.create({
  data: { agentId: '<UUID>', databaseId: '<UUID>', ownerId: '<UUID>', threadId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
