# platformDeleteSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformDeleteSitePreview

## Usage

```typescript
const { mutate } = usePlatformDeleteSitePreviewMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { targetName: '<String>', targetSiteId: '<UUID>' } });
```

## Examples

### Use usePlatformDeleteSitePreviewMutation

```typescript
const { mutate, isPending } = usePlatformDeleteSitePreviewMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { targetName: '<String>', targetSiteId: '<UUID>' } });
```
