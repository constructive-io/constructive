# filesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Artifacts of constructive_storage_public.files: what machines made of a file, one row per kind, name and language

## Usage

```typescript
db.filesArtifact.findMany({ select: { id: true } }).execute()
db.filesArtifact.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.filesArtifact.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.filesArtifact.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all filesArtifact records

```typescript
const items = await db.filesArtifact.findMany({
  select: { id: true, actorId: true }
}).execute();
```
