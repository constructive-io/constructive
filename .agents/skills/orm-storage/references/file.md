# file

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Individual file records within buckets, with immutable identity fields and mutable metadata

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

## Usage

```typescript
db.file.findMany({ select: { id: true } }).execute()
db.file.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.file.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute()
db.file.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all file records

```typescript
const items = await db.file.findMany({
  select: { id: true, actorId: true }
}).execute();
```
