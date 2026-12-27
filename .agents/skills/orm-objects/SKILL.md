---
name: orm-objects
description: ORM client for the objects API — provides typed CRUD operations for 5 tables and 9 custom operations
---

# orm-objects

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

ORM client for the objects API — provides typed CRUD operations for 5 tables and 9 custom operations

## Usage

```typescript
// Import the ORM client
import { db } from './orm';

// Available models: commit, getAllTreeNodesRecord, object, ref, store
db.<model>.findMany({ select: { id: true } }).execute()
db.<model>.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.<model>.create({ data: { ... }, select: { id: true } }).execute()
db.<model>.update({ where: { id: '<UUID>' }, data: { ... }, select: { id: true } }).execute()
db.<model>.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### Query records

```typescript
const items = await db.commit.findMany({
  select: { id: true }
}).execute();
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [commit](references/commit.md)
- [get-all-tree-nodes-record](references/get-all-tree-nodes-record.md)
- [object](references/object.md)
- [ref](references/ref.md)
- [store](references/store.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [init-empty-repo](references/init-empty-repo.md)
- [insert-node-at-path](references/insert-node-at-path.md)
- [insert-nodes-at-paths](references/insert-nodes-at-paths.md)
- [provision-bucket](references/provision-bucket.md)
- [set-and-commit](references/set-and-commit.md)
- [set-data-at-path](references/set-data-at-path.md)
- [set-many-and-commit](references/set-many-and-commit.md)
