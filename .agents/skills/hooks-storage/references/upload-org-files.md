# uploadOrgFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

## Usage

```typescript
const { mutate } = useUploadOrgFilesMutation({ selection: { fields: { /* fields to return */ } } }); mutate({ input: { bucketKey: '<String>', files: '<UploadOrgFileBulkFileInput>', isPublic: '<Boolean>', ownerId: '<UUID>' } });
```

## Examples

### Use useUploadOrgFilesMutation

```typescript
const { mutate, isPending } = useUploadOrgFilesMutation({ selection: { fields: { /* fields to return */ } } });
mutate({ input: { bucketKey: '<String>', files: '<UploadOrgFileBulkFileInput>', isPublic: '<Boolean>', ownerId: '<UUID>' } });
```
