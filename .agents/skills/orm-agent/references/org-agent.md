# orgAgent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Agent instance registry (human-managed or ephemeral sub-agents)

## Usage

```typescript
db.orgAgent.findMany({ select: { id: true } }).execute()
db.orgAgent.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgent.create({ data: { config: '<JSON>', entityId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' }, select: { id: true } }).execute()
db.orgAgent.update({ where: { id: '<UUID>' }, data: { config: '<JSON>' }, select: { id: true } }).execute()
db.orgAgent.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgent records

```typescript
const items = await db.orgAgent.findMany({
  select: { id: true, config: true }
}).execute();
```

### Create a orgAgent

```typescript
const item = await db.orgAgent.create({
  data: { config: '<JSON>', entityId: '<UUID>', isEphemeral: '<Boolean>', name: '<String>', ownerId: '<UUID>', parentId: '<UUID>', personaId: '<UUID>', profilePicture: '<Image>', status: '<String>', systemPrompt: '<String>' },
  select: { id: true }
}).execute();
```
