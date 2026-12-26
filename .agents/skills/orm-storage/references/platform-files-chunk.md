# platformFilesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for PlatformFilesChunk records

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

## Usage

```typescript
db.platformFilesChunk.findMany({ select: { id: true } }).execute()
db.platformFilesChunk.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformFilesChunk.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.platformFilesChunk.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformFilesChunk records

```typescript
const items = await db.platformFilesChunk.findMany({
  select: { id: true, actorId: true }
}).execute();
```
