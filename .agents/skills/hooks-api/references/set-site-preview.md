# setSitePreview

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setSitePreview

## Usage

```typescript
const { mutate } = useSetSitePreviewMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { targetCommitId: '<UUID>', targetName: '<String>', targetSiteId: '<UUID>' } });
```

## Examples

### Use useSetSitePreviewMutation

```typescript
const { mutate, isPending } = useSetSitePreviewMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { targetCommitId: '<UUID>', targetName: '<String>', targetSiteId: '<UUID>' } });
```
