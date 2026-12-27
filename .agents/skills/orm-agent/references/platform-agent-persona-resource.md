# platformAgentPersonaResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Resources (skills, knowledge, conventions) attached to an agent persona

## Usage

```typescript
db.platformAgentPersonaResource.findMany({ select: { id: true } }).execute()
db.platformAgentPersonaResource.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentPersonaResource.create({ data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentPersonaResource.update({ where: { id: '<UUID>' }, data: { createdBy: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentPersonaResource.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentPersonaResource records

```typescript
const items = await db.platformAgentPersonaResource.findMany({
  select: { id: true, createdBy: true }
}).execute();
```

### Create a platformAgentPersonaResource

```typescript
const item = await db.platformAgentPersonaResource.create({
  data: { createdBy: '<UUID>', createdByPrincipal: '<UUID>', personaId: '<UUID>', position: '<Int>', resourceId: '<UUID>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
