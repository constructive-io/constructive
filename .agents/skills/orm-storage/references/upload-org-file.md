# uploadOrgFile

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload a file: resolves the bucket by key, creates the file row, and returns a presigned PUT URL.

## Usage

```typescript
db.mutation.uploadOrgFile({ input: '<UploadOrgFileInput>' }).execute()
```

## Examples

### Run uploadOrgFile

```typescript
const result = await db.mutation.uploadOrgFile({ input: '<UploadOrgFileInput>' }).execute();
```
