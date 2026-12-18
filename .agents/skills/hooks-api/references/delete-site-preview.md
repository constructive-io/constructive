# deleteSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for deleteSitePreview

## Usage

```typescript
const { mutate } = useDeleteSitePreviewMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { targetName: '<String>', targetSiteId: '<UUID>' } });
```

## Examples

### Use useDeleteSitePreviewMutation

```typescript
const { mutate, isPending } = useDeleteSitePreviewMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { targetName: '<String>', targetSiteId: '<UUID>' } });
```
