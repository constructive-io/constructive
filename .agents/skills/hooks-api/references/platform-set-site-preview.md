# platformSetSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformSetSitePreview

## Usage

```typescript
const { mutate } = usePlatformSetSitePreviewMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { targetCommitId: '<UUID>', targetName: '<String>', targetSiteId: '<UUID>' } });
```

## Examples

### Use usePlatformSetSitePreviewMutation

```typescript
const { mutate, isPending } = usePlatformSetSitePreviewMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { targetCommitId: '<UUID>', targetName: '<String>', targetSiteId: '<UUID>' } });
```
