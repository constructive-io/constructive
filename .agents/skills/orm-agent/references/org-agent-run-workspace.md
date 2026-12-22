# orgAgentRunWorkspace

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

One repository an agent run works in: its remote, branch, commits and how the work is published

## Usage

```typescript
db.orgAgentRunWorkspace.findMany({ select: { id: true } }).execute()
db.orgAgentRunWorkspace.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentRunWorkspace.create({ data: { actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', entityId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', runId: '<UUID>', state: '<String>', visibility: '<String>' }, select: { id: true } }).execute()
db.orgAgentRunWorkspace.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentRunWorkspace.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentRunWorkspace records

```typescript
const items = await db.orgAgentRunWorkspace.findMany({
  select: { id: true, actorId: true }
}).execute();
```

### Create a orgAgentRunWorkspace

```typescript
const item = await db.orgAgentRunWorkspace.create({
  data: { actorId: '<UUID>', artifacts: '<JSON>', baseBranch: '<String>', baseCommit: '<String>', branch: '<String>', clonedAt: '<Datetime>', entityId: '<UUID>', headCommit: '<String>', lastUsedAt: '<Datetime>', ordinal: '<Int>', provider: '<String>', publication: '<String>', repo: '<String>', runId: '<UUID>', state: '<String>', visibility: '<String>' },
  select: { id: true }
}).execute();
```
