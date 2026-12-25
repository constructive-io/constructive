# stepUpOptionsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for StepUpOptionsRecord records

## Usage

```typescript
db.stepUpOptionsRecord.findMany({ select: { id: true } }).execute()
db.stepUpOptionsRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.stepUpOptionsRecord.update({ where: { id: '<UUID>' }, data: { acceptsShortcuts: '<Boolean>' }, select: { id: true } }).execute()
db.stepUpOptionsRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all stepUpOptionsRecord records

```typescript
const items = await db.stepUpOptionsRecord.findMany({
  select: { id: true, acceptsShortcuts: true }
}).execute();
```
