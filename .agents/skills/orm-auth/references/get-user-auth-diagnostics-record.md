# getUserAuthDiagnosticsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for GetUserAuthDiagnosticsRecord records

## Usage

```typescript
db.getUserAuthDiagnosticsRecord.findMany({ select: { id: true } }).execute()
db.getUserAuthDiagnosticsRecord.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.getUserAuthDiagnosticsRecord.update({ where: { id: '<UUID>' }, data: { backupCodesCount: '<Int>' }, select: { id: true } }).execute()
db.getUserAuthDiagnosticsRecord.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all getUserAuthDiagnosticsRecord records

```typescript
const items = await db.getUserAuthDiagnosticsRecord.findMany({
  select: { id: true, backupCodesCount: true }
}).execute();
```
