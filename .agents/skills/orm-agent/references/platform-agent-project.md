# platformAgentProject

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

A named project that agent threads are filed under

## Usage

```typescript
db.platformAgentProject.findMany({ select: { id: true } }).execute()
db.platformAgentProject.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentProject.create({ data: { name: '<String>', ownerId: '<UUID>', visibility: '<String>' }, select: { id: true } }).execute()
db.platformAgentProject.update({ where: { id: '<UUID>' }, data: { name: '<String>' }, select: { id: true } }).execute()
db.platformAgentProject.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentProject records

```typescript
const items = await db.platformAgentProject.findMany({
  select: { id: true, name: true }
}).execute();
```

### Create a platformAgentProject

```typescript
const item = await db.platformAgentProject.create({
  data: { name: '<String>', ownerId: '<UUID>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
