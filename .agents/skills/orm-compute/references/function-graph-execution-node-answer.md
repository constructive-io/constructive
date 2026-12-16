# functionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Answers people give to graph nodes parked waiting on a human; each insert settles the node on its approved or rejected port

## Usage

```typescript
db.functionGraphExecutionNodeAnswer.findMany({ select: { id: true } }).execute()
db.functionGraphExecutionNodeAnswer.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.functionGraphExecutionNodeAnswer.create({ data: { actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' }, select: { id: true } }).execute()
db.functionGraphExecutionNodeAnswer.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.functionGraphExecutionNodeAnswer.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all functionGraphExecutionNodeAnswer records

```typescript
const items = await db.functionGraphExecutionNodeAnswer.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a functionGraphExecutionNodeAnswer

```typescript
const item = await db.functionGraphExecutionNodeAnswer.create({
  data: { actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' },
  select: { id: true }
}).execute();
```
