# uploadFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

## Usage

```typescript
db.mutation.uploadFile({ input: '<UploadFileInput>' }, { select: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } }).execute()
```

## Examples

### Run uploadFile

```typescript
const result = await db.mutation.uploadFile({ input: '<UploadFileInput>' }, { select: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } }).execute();
```
