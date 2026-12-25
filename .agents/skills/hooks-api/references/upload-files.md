# uploadFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

## Usage

```typescript
const { mutate } = useUploadFilesMutation({ selection: { fields: { /* fields to return */ } } }); mutate({ input: { bucketKey: '<String>', databaseId: '<UUID>', files: '<UploadFileBulkFileInput>', isPublic: '<Boolean>' } });
```

## Examples

### Use useUploadFilesMutation

```typescript
const { mutate, isPending } = useUploadFilesMutation({ selection: { fields: { /* fields to return */ } } });
mutate({ input: { bucketKey: '<String>', databaseId: '<UUID>', files: '<UploadFileBulkFileInput>', isPublic: '<Boolean>' } });
```
