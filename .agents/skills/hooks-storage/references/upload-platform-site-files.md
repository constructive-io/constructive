# uploadPlatformSiteFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for uploadPlatformSiteFiles

## Usage

```typescript
const { mutate } = useUploadPlatformSiteFilesMutation({ selection: { fields: { /* fields to return */ } } }); mutate({ input: { checkOnly: '<Boolean>', files: '<UploadPlatformSiteFileInput>', siteId: '<UUID>' } });
```

## Examples

### Use useUploadPlatformSiteFilesMutation

```typescript
const { mutate, isPending } = useUploadPlatformSiteFilesMutation({ selection: { fields: { /* fields to return */ } } });
mutate({ input: { checkOnly: '<Boolean>', files: '<UploadPlatformSiteFileInput>', siteId: '<UUID>' } });
```
