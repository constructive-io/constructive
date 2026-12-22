# orgAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Unified skills and knowledge resources for agent retrieval

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

**Unified Search API fields:** `search`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```typescript
db.orgAgentResource.findMany({ select: { id: true } }).execute()
db.orgAgentResource.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.orgAgentResource.create({ data: { archivedAt: '<Datetime>', body: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.orgAgentResource.update({ where: { id: '<UUID>' }, data: { archivedAt: '<Datetime>' }, select: { id: true } }).execute()
db.orgAgentResource.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all orgAgentResource records

```typescript
const items = await db.orgAgentResource.findMany({
  select: { id: true, archivedAt: true }
}).execute();
```

### Create a orgAgentResource

```typescript
const item = await db.orgAgentResource.create({
  data: { archivedAt: '<Datetime>', body: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', embedding: '<Vector>', entityId: '<UUID>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
