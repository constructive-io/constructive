# filesChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for FilesChunk records

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

## Usage

```typescript
db.filesChunk.findMany({ select: { id: true } }).execute()
db.filesChunk.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.filesChunk.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.filesChunk.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all filesChunk records

```typescript
const items = await db.filesChunk.findMany({
  select: { id: true, actorId: true }
}).execute();
```
