# uploadSiteFiles

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for uploadSiteFiles

## Usage

```typescript
const { mutate } = useUploadSiteFilesMutation({ selection: { fields: { /* fields to return */ } } }); mutate({ input: { checkOnly: '<Boolean>', files: '<UploadSiteFileInput>', siteId: '<UUID>' } });
```

## Examples

### Use useUploadSiteFilesMutation

```typescript
const { mutate, isPending } = useUploadSiteFilesMutation({ selection: { fields: { /* fields to return */ } } });
mutate({ input: { checkOnly: '<Boolean>', files: '<UploadSiteFileInput>', siteId: '<UUID>' } });
```
