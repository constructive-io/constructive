---
name: orm-remote
description: ORM client for the remote API — provides typed CRUD operations for 4 tables and 5 custom operations
---

# orm-remote

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

ORM client for the remote API — provides typed CRUD operations for 4 tables and 5 custom operations

## Usage

```typescript
// Import the ORM client
import { db } from './orm';

// Available models: machine, machineMessage, machineProjectLocation, machineSession
db.<model>.findMany({ select: { id: true } }).execute()
db.<model>.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.<model>.create({ data: { ... }, select: { id: true } }).execute()
db.<model>.update({ where: { id: '<UUID>' }, data: { ... }, select: { id: true } }).execute()
db.<model>.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### Query records

```typescript
const items = await db.machine.findMany({
  select: { id: true }
}).execute();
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
