# orgAgentResourceChunk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

ORM operations for OrgAgentResourceChunk records

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

**Unified Search API fields:** `search`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```typescript
db.orgAgentResourceChunk.findMany({ select: { id: true } }).execute()
db.orgAgentResourceChunk.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentResourceChunk.create({ data: { body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', entityId: '<UUID>', langCode: '<String>', metadata: '<JSON>', orgAgentResourceId: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentResourceChunk.update({ where: { id: '<UUID>' }, data: { body: '<String>' }, select: { id: true } }).execute()
db.orgAgentResourceChunk.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentResourceChunk records

```typescript
const items = await db.orgAgentResourceChunk.findMany({
  select: { id: true, body: true }
}).execute();
```

### Create a orgAgentResourceChunk

```typescript
const item = await db.orgAgentResourceChunk.create({
  data: { body: '<String>', chunkIndex: '<Int>', embedding: '<Vector>', entityId: '<UUID>', langCode: '<String>', metadata: '<JSON>', orgAgentResourceId: '<UUID>' },
  select: { id: true }
}).execute();
```
