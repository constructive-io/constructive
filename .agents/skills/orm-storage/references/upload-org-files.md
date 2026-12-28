# uploadOrgFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

## Usage

```typescript
db.mutation.uploadOrgFiles({ input: { bucketKey: '<String>', files: '<UploadOrgFileBulkFileInput>', isPublic: '<Boolean>', ownerId: '<UUID>' } }).execute()
```

## Examples

### Run uploadOrgFiles

```typescript
const result = await db.mutation.uploadOrgFiles({ input: { bucketKey: '<String>', files: '<UploadOrgFileBulkFileInput>', isPublic: '<Boolean>', ownerId: '<UUID>' } }).execute();
```
