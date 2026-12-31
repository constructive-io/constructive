# platformAgentResource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Unified skills and knowledge resources for agent retrieval

**pgvector embedding fields:** `embedding`
High-dimensional vector columns for semantic similarity search. Query via the Unified Search API pgvector adapter using cosine, L2, or inner-product distance.

**Unified Search API fields:** `search`
Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

## Usage

```typescript
db.platformAgentResource.findMany({ select: { id: true } }).execute()
db.platformAgentResource.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.platformAgentResource.create({ data: { allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' }, select: { id: true } }).execute()
db.platformAgentResource.update({ where: { id: '<UUID>' }, data: { allowedTools: '<String>' }, select: { id: true } }).execute()
db.platformAgentResource.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### List all platformAgentResource records

```typescript
const items = await db.platformAgentResource.findMany({
  select: { id: true, allowedTools: true }
}).execute();
```

### Create a platformAgentResource

```typescript
const item = await db.platformAgentResource.create({
  data: { allowedTools: '<String>', alwaysOn: '<Boolean>', archivedAt: '<Datetime>', argumentHint: '<String>', body: '<String>', compatibility: '<String>', createdBy: '<UUID>', createdByPrincipal: '<UUID>', description: '<String>', disableModelInvocation: '<Boolean>', embedding: '<Vector>', isActive: '<Boolean>', isArchived: '<Boolean>', keywords: '<String>', kind: '<String>', license: '<String>', metadata: '<JSON>', slug: '<String>', title: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' },
  select: { id: true }
}).execute();
```
