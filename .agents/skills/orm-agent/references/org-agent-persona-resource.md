# orgAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
db.orgAgentPersonaResource.findMany({ select: { id: true } }).execute()
db.orgAgentPersonaResource.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', entityId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentPersonaResource.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentPersonaResource records

```typescript
const items = await db.orgAgentPersonaResource.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a orgAgentPersonaResource

```typescript
const item = await db.orgAgentPersonaResource.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', entityId: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
