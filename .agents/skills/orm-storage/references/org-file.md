# orgFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Individual file records within buckets, with immutable identity fields and mutable metadata

## Usage

```typescript
db.orgFile.findMany({ select: { id: true } }).execute()
db.orgFile.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgFile.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.orgFile.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgFile records

```typescript
const items = await db.orgFile.findMany({
  select: { id: true, actorId: true }
}).execute();
```
