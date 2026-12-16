# agentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

A named project that agent threads are filed under

## Usage

```typescript
db.agentProject.findMany({ select: { id: true } }).execute()
db.agentProject.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentProject.create({ data: { databaseId: '<UUID>', name: '<String>', ownerId: '<UUID>', primaryDatabaseId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.agentProject.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute()
db.agentProject.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentProject records

```typescript
const items = await db.agentProject.findMany({
  select: { id: true, databaseId: true }
}).execute();
```

### Create a agentProject

```typescript
const item = await db.agentProject.create({
  data: { databaseId: '<UUID>', name: '<String>', ownerId: '<UUID>', primaryDatabaseId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
