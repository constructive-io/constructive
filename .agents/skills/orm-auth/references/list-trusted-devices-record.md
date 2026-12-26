# listTrustedDevicesRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for ListTrustedDevicesRecord records

## Usage

```typescript
db.listTrustedDevicesRecord.findMany({ select: { id: true } }).execute()
db.listTrustedDevicesRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.listTrustedDevicesRecord.update({ where: { id: '<UUID>' }, data: { label: '<String>' }, select: { id: true } }).execute()
db.listTrustedDevicesRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all listTrustedDevicesRecord records

```typescript
const items = await db.listTrustedDevicesRecord.findMany({
  select: { id: true, label: true }
}).execute();
```
