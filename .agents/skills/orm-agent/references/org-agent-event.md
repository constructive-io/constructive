# orgAgentEvent

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Append-only transcript of an agent run: one agent session entry per row, stored verbatim

## Usage

```typescript
db.orgAgentEvent.findMany({ select: { id: true } }).execute()
db.orgAgentEvent.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentEvent.create({ data: { actorId: '<UUID>', appendKey: '<String>', entityId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentEvent.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentEvent records

```typescript
const items = await db.orgAgentEvent.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentEvent

```typescript
const item = await db.orgAgentEvent.create({
  data: { actorId: '<UUID>', appendKey: '<String>', entityId: '<UUID>', entry: '<JSON>', recordedAt: '<Datetime>', runId: '<UUID>', seq: '<Int>', transcriptFormat: '<String>', transcriptVersion: '<Int>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
