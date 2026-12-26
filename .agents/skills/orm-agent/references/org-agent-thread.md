# orgAgentThread

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Top-level AI/LLM conversation thread

## Usage

```typescript
db.orgAgentThread.findMany({ select: { id: true } }).execute()
db.orgAgentThread.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentThread.create({ data: { agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentThread.update({ where: { id: '<UUID>' }, data: { agentId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentThread.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentThread records

```typescript
const items = await db.orgAgentThread.findMany({
  select: { id: true, agentId: true }
}).execute();
```

### Create a orgAgentThread

```typescript
const item = await db.orgAgentThread.create({
  data: { agentId: '<UUID>', archivedAt: '<Datetime>', entityId: '<UUID>', isArchived: '<Boolean>', mode: '<String>', model: '<String>', ownerId: '<UUID>', parentThreadId: '<UUID>', permissionMode: '<String>', promptTemplateId: '<UUID>', refs: '<JSON>', status: '<String>', statusChangedAt: '<Datetime>', statusNote: '<String>', statusReason: '<String>', systemPrompt: '<String>', tags: '<String>', thinkingLevel: '<String>', title: '<String>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
