# uploadPlatformFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

## Usage

```typescript
db.mutation.uploadPlatformFile({ input: '<UploadPlatformFileInput>' }, { select: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } }).execute()
```

## Examples

### Run uploadPlatformFile

```typescript
const result = await db.mutation.uploadPlatformFile({ input: '<UploadPlatformFileInput>' }, { select: { deduplicated: true, expiresAt: true, file: true, fileId: true, key: true, uploadHeaders: true, uploadUrl: true } }).execute();
```
