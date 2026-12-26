# uploadOrgFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Upload multiple files: resolves the bucket by key, creates file rows, and returns presigned PUT URLs for each. Accepts at most the bucket's `maxBulkFiles` files per call.

## Usage

```bash
csdk upload-org-files --input.bucketKey <String> --input.files <UploadOrgFileBulkFileInput> --input.isPublic <Boolean> --input.ownerId <UUID>
```

## Examples

### Run uploadOrgFiles

```bash
csdk upload-org-files --input.bucketKey <String> --input.files <UploadOrgFileBulkFileInput> --input.isPublic <Boolean> --input.ownerId <UUID>
```
