# uploadSiteFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the uploadSiteFiles mutation

## Usage

```typescript
db.mutation.uploadSiteFiles({ input: { checkOnly: '<Boolean>', files: '<UploadSiteFileInput>', siteId: '<UUID>' } }).execute()
```

## Examples

### Run uploadSiteFiles

```typescript
const result = await db.mutation.uploadSiteFiles({ input: { checkOnly: '<Boolean>', files: '<UploadSiteFileInput>', siteId: '<UUID>' } }).execute();
```
