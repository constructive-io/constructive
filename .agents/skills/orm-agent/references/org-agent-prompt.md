# orgAgentPrompt

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Shared system prompt templates for agent conversations

## Usage

```typescript
db.orgAgentPrompt.findMany({ select: { id: true } }).execute()
db.orgAgentPrompt.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentPrompt.create({ data: { content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentPrompt.update({ where: { id: '<UUID>' }, data: { content: '<String>' }, select: { id: true } }).execute()
db.orgAgentPrompt.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentPrompt records

```typescript
const items = await db.orgAgentPrompt.findMany({
  select: { id: true, content: true }
}).execute();
```

### Create a orgAgentPrompt

```typescript
const item = await db.orgAgentPrompt.create({
  data: { content: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', entityId: '<UUID>', isDefault: '<Boolean>', metadata: '<JSON>', name: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
