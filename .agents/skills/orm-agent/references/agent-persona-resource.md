# agentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
db.agentPersonaResource.findMany({ select: { id: true } }).execute()
db.agentPersonaResource.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.agentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.agentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.agentPersonaResource.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all agentPersonaResource records

```typescript
const items = await db.agentPersonaResource.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a agentPersonaResource

```typescript
const item = await db.agentPersonaResource.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', databaseId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
