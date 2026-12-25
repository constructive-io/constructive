# uploadPlatformSiteFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the uploadPlatformSiteFiles mutation

## Usage

```typescript
db.mutation.uploadPlatformSiteFiles({ input: { checkOnly: '<Boolean>', files: '<UploadPlatformSiteFileInput>', siteId: '<UUID>' } }).execute()
```

## Examples

### Run uploadPlatformSiteFiles

```typescript
const result = await db.mutation.uploadPlatformSiteFiles({ input: { checkOnly: '<Boolean>', files: '<UploadPlatformSiteFileInput>', siteId: '<UUID>' } }).execute();
```
