---
name: hooks-remote
description: React Query hooks for the remote API — provides typed query and mutation hooks for 4 tables and 5 custom operations
---

# hooks-remote

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

React Query hooks for the remote API — provides typed query and mutation hooks for 4 tables and 5 custom operations

## Usage

```typescript
// Import hooks
import { useMachinesQuery } from './hooks';

// Query hooks: use<Model>Query, use<Model>sQuery
// Mutation hooks: useCreate<Model>Mutation, useUpdate<Model>Mutation, useDelete<Model>Mutation
// Bulk mutation hooks (when enabled): useBulkCreate<Model>Mutation, useBulkUpsert<Model>Mutation, etc.

const { data, isLoading } = useMachinesQuery({
  selection: { fields: { id: true } },
});
```

## Examples

### Query records

```typescript
const { data, isLoading } = useMachinesQuery({
  selection: { fields: { id: true } },
});
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [machine](references/machine.md)
- [machine-message](references/machine-message.md)
- [machine-project-location](references/machine-project-location.md)
- [machine-session](references/machine-session.md)
- [current-database-id](references/current-database-id.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [machines-enroll](references/machines-enroll.md)
- [provision-bucket](references/provision-bucket.md)
