# tableNodeProvision

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Authored nodes applied to a table, with their input before registry defaults, position in nodes[], and the field IDs returned by the generator.

## Usage

```typescript
db.tableNodeProvision.findMany({ select: { id: true } }).execute()
db.tableNodeProvision.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.tableNodeProvision.update({ where: { id: '<UUID>' }, data: { data: '<JSON>' }, select: { id: true } }).execute()
db.tableNodeProvision.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all tableNodeProvision records

```typescript
const items = await db.tableNodeProvision.findMany({
  select: { id: true, data: true }
}).execute();
```
