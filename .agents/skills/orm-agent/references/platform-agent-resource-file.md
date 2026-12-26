# platformAgentResourceFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Bundled files (references, scripts, assets) belonging to an agent resource

## Usage

```typescript
db.platformAgentResourceFile.findMany({ select: { id: true } }).execute()
db.platformAgentResourceFile.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentResourceFile.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentResourceFile.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentResourceFile.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentResourceFile records

```typescript
const items = await db.platformAgentResourceFile.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a platformAgentResourceFile

```typescript
const item = await db.platformAgentResourceFile.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', file: '<Upload>', path: '<String>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
