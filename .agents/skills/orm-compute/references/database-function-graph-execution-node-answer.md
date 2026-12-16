# databaseFunctionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Answers people give to graph nodes parked waiting on a human; each insert settles the node on its approved or rejected port

## Usage

```typescript
db.databaseFunctionGraphExecutionNodeAnswer.findMany({ select: { id: true } }).execute()
db.databaseFunctionGraphExecutionNodeAnswer.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.databaseFunctionGraphExecutionNodeAnswer.create({ data: { actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' }, select: { id: true } }).execute()
db.databaseFunctionGraphExecutionNodeAnswer.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.databaseFunctionGraphExecutionNodeAnswer.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all databaseFunctionGraphExecutionNodeAnswer records

```typescript
const items = await db.databaseFunctionGraphExecutionNodeAnswer.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a databaseFunctionGraphExecutionNodeAnswer

```typescript
const item = await db.databaseFunctionGraphExecutionNodeAnswer.create({
  data: { actorId: '<UUID>', approved: '<Boolean>', executionId: '<UUID>', feedback: '<JSON>', nodeName: '<String>' },
  select: { id: true }
}).execute();
```
