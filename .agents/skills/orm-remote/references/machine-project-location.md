# machineProjectLocation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Owner-private project working directories, one row per machine and project

## Usage

```typescript
db.machineProjectLocation.findMany({ select: { id: true } }).execute()
db.machineProjectLocation.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.machineProjectLocation.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', cwd: '<String>', entityId: '<UUID>', machineId: '<UUID>', projectKey: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.machineProjectLocation.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.machineProjectLocation.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all machineProjectLocation records

```typescript
const items = await db.machineProjectLocation.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a machineProjectLocation

```typescript
const item = await db.machineProjectLocation.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', cwd: '<String>', entityId: '<UUID>', machineId: '<UUID>', projectKey: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
