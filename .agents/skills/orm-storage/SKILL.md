---
name: orm-storage
description: ORM client for the storage API — provides typed CRUD operations for 10 tables and 14 custom operations
---

# orm-storage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

ORM client for the storage API — provides typed CRUD operations for 10 tables and 14 custom operations

## Usage

```typescript
// Import the ORM client
import { db } from './orm';

// Available models: bucket, file, filesArtifact, filesChunk, orgBucket, orgFile, platformBucket, platformFile, ...
db.<model>.findMany({ select: { id: true } }).execute()
db.<model>.findOne({ id: '<UUID>', select: { id: true } }).execute()
db.<model>.create({ data: { ... }, select: { id: true } }).execute()
db.<model>.update({ where: { id: '<UUID>' }, data: { ... }, select: { id: true } }).execute()
db.<model>.delete({ where: { id: '<UUID>' } }).execute()
```

## Examples

### Query records

```typescript
const items = await db.bucket.findMany({
  select: { id: true }
}).execute();
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [bucket](references/bucket.md)
- [file](references/file.md)
- [files-artifact](references/files-artifact.md)
- [files-chunk](references/files-chunk.md)
- [org-bucket](references/org-bucket.md)
- [org-file](references/org-file.md)
- [platform-bucket](references/platform-bucket.md)
- [platform-file](references/platform-file.md)
- [platform-files-artifact](references/platform-files-artifact.md)
- [platform-files-chunk](references/platform-files-chunk.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [files-rename](references/files-rename.md)
- [org-files-rename](references/org-files-rename.md)
- [platform-files-rename](references/platform-files-rename.md)
- [provision-bucket](references/provision-bucket.md)
- [upload-file](references/upload-file.md)
- [upload-files](references/upload-files.md)
- [upload-org-file](references/upload-org-file.md)
- [upload-org-files](references/upload-org-files.md)
- [upload-platform-file](references/upload-platform-file.md)
- [upload-platform-files](references/upload-platform-files.md)
- [upload-platform-site-files](references/upload-platform-site-files.md)
- [upload-site-files](references/upload-site-files.md)
