# platformFilesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Artifacts of constructive_storage_public.platform_files: what machines made of a file, one row per kind, name and language

## Usage

```typescript
db.platformFilesArtifact.findMany({ select: { id: true } }).execute()
db.platformFilesArtifact.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformFilesArtifact.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformFilesArtifact.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformFilesArtifact records

```typescript
const items = await db.platformFilesArtifact.findMany({
  select: { id: true, actorId: true }
}).execute();
```
