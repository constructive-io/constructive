# uploadFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

## Usage

```typescript
const { mutate } = useUploadFileMutation({ selection: { fields: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } } }); mutate({ input: '<UploadFileInput>' });
```

## Examples

### Use useUploadFileMutation

```typescript
const { mutate, isPending } = useUploadFileMutation({ selection: { fields: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } } });
mutate({ input: '<UploadFileInput>' });
```
