# agentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Bundled files (references, scripts, assets) belonging to an agent resource

## Usage

```typescript
db.agentResourceFile.findMany({ select: { id: true } }).execute()
db.agentResourceFile.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentResourceFile.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.agentResourceFile.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.agentResourceFile.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentResourceFile records

```typescript
const items = await db.agentResourceFile.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a agentResourceFile

```typescript
const item = await db.agentResourceFile.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
