# uploadPlatformFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

## Usage

```typescript
const { mutate } = useUploadPlatformFilesMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { bucketKey: '<String>', files: '<UploadPlatformFileBulkFileInput>', isPublic: '<Boolean>' } });
```

## Examples

### Use useUploadPlatformFilesMutation

```typescript
const { mutate, isPending } = useUploadPlatformFilesMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { bucketKey: '<String>', files: '<UploadPlatformFileBulkFileInput>', isPublic: '<Boolean>' } });
```
