# orgAgentPersona

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent persona templates (role, system prompt, default skills/knowledge)

## Usage

```typescript
db.orgAgentPersona.findMany({ select: { id: true } }).execute()
db.orgAgentPersona.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentPersona.create({ data: { config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', resources: '<String>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentPersona.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute()
db.orgAgentPersona.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentPersona records

```typescript
const items = await db.orgAgentPersona.findMany({
  select: { id: true, config: true }
}).execute();
```

### Create a orgAgentPersona

```typescript
const item = await db.orgAgentPersona.create({
  data: { config: '<JSON>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isActive: '<Boolean>', name: '<String>', profilePicture: '<Image>', resources: '<String>', slug: '<String>', systemPrompt: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
